-- ============================================================================
-- community_invites — Phase 20-02, plan 2, task 2
-- 2026-12-29
--
-- An invite is A RECORD AND A NOTIFICATION, never a link or a code (Chris's
-- ruling, 2026-12-10). An invite that names its recipient cannot be forwarded,
-- screenshotted, or outlive the reason for it.
--
-- Design: docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md §8.3
--
-- 🔴 THE INVITEE CAN READ NOTHING ABOUT THE COMMUNITY, and that fact shapes this
--    whole plan. All three policies that reach a community key on MEMBERSHIP:
--      · communities_select_member      -> the caller's own slice_members rows
--      · community_moderators_select_own -> user_id = current_user_id()
--      · slice_members_select_own        -> user_id = current_user_id()
--    An invitee is by definition not yet a member, so they cannot learn the
--    community's name, its tagline, or who moderates it from any table. That is
--    why `my_community_invites` (task 3) exists and why the invitation card is
--    rendered from a DEFINER rather than a join.
--
-- 🔴 KEYED ON THE COMMUNITY, NOT THE SLICE TYPE. The 2026-12-10 spec's
--    INVITABLE_SLICE_TYPES allowlist predates communities and said so: "the
--    communities project introduces the discriminator." It has. "A communities row
--    exists for this slice" cannot go stale the way a type check can, and it needs
--    no second copy pinned by a guard.
--
-- 🔴 STATUS VOCABULARY: pending / accepted / declined / revoked, and TERMINAL ROWS
--    ARE KEPT. `friendships` uses REQ_LOW/REQ_HIGH because a friendship is
--    SYMMETRIC and the row itself must encode direction; an invite is asymmetric
--    and already carries inviter_id and invitee_id, so direction needs no encoding
--    in the status. Keeping declined and revoked rows is what lets a moderator see
--    that they already asked, and gives plan 3's trail something to read.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. The table.
-- ---------------------------------------------------------------------------
CREATE TABLE civic_spaces.community_invites (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id uuid NOT NULL REFERENCES civic_spaces.communities(id) ON DELETE CASCADE,
    invitee_id   text NOT NULL,
    inviter_id   text NOT NULL,
    status       text NOT NULL DEFAULT 'pending',
    created_at   timestamptz NOT NULL DEFAULT now(),
    responded_at timestamptz,

    CONSTRAINT community_invites_status_check
      CHECK (status IN ('pending', 'accepted', 'declined', 'revoked'))
);

COMMENT ON TABLE civic_spaces.community_invites IS
  'One invitation to one named person. Never a link or a code. Terminal rows are kept, never deleted: a moderator must be able to see that they already asked, and the trail reads these rows.';
COMMENT ON COLUMN civic_spaces.community_invites.status IS
  'pending -> accepted | declined | revoked. Terminal states are final; every transition is made by a DEFINER with status = ''pending'' in the UPDATE''s own WHERE clause, so two concurrent responses cannot both win.';

-- ---------------------------------------------------------------------------
-- 2. 🔴 A PARTIAL UNIQUE INDEX, which is the whole concurrency story.
--    One PENDING invite per (community, person) — but a plain
--    UNIQUE (community_id, invitee_id) would forbid re-inviting someone who
--    declined, which is a real need and not an edge case.
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX community_invites_one_pending
    ON civic_spaces.community_invites (community_id, invitee_id)
 WHERE status = 'pending';

-- `my_community_invites` reads exactly this shape.
CREATE INDEX community_invites_by_invitee
    ON civic_spaces.community_invites (invitee_id, status);

-- A moderator's sent-invite list pages on this one.
CREATE INDEX community_invites_by_community
    ON civic_spaces.community_invites (community_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 3. RLS. ONE policy, and no write policy at all.
--    🔴 The invitee may read their own invites — that is what makes the row a
--       record rather than a secret. Everything else, including a moderator
--       reading the invites they sent, goes through a DEFINER (task 3), exactly
--       the way slice_members already works: it has no INSERT/UPDATE/DELETE
--       policy anywhere and never has.
-- ---------------------------------------------------------------------------
ALTER TABLE civic_spaces.community_invites ENABLE ROW LEVEL SECURITY;

CREATE POLICY "community_invites_select_own"
    ON civic_spaces.community_invites
    FOR SELECT
    TO authenticated
    USING (invitee_id = civic_spaces.current_user_id());

REVOKE ALL ON civic_spaces.community_invites FROM PUBLIC, anon;
GRANT SELECT ON civic_spaces.community_invites TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. The notification type (C8). Dropped and re-added in one transaction:
--    between the two statements the column is unconstrained, which is why this
--    is not two migrations.
-- ---------------------------------------------------------------------------
ALTER TABLE civic_spaces.notifications DROP CONSTRAINT notifications_event_type_check;
ALTER TABLE civic_spaces.notifications ADD CONSTRAINT notifications_event_type_check
  CHECK (event_type IN ('reply', 'friend_request', 'friend_accepted', 'warn', 'community_invite'));

-- ---------------------------------------------------------------------------
-- 5. The trigger.
--
--    🔑 A TRIGGER RATHER THAN A LINE INSIDE invite_to_community, matching the
--       friend_request precedent in 20260328100000: a later writer that forgets
--       to notify cannot exist.
--
--    🔴 THE COMMUNITY NAME TRAVELS IN reference_excerpt, and it has to. The
--       recipient is not a member, so they cannot read `communities`, and
--       useNotifications has no join that could reach it. This function is
--       DEFINER and can. The column already carries a reply's excerpt for exactly
--       this reason. ⚠ It is a SNAPSHOT and goes stale if the community is
--       renamed; that is acceptable, because the card it leads to reads live.
--
--    ⚠ NO `ON CONFLICT … DO UPDATE` GROUPING, deliberately differing from phase
--      4. That grouping exists to collapse many friend requests into one row.
--      An invite is one decision about one community, and merging two
--      communities' invitations into a single notification would ask someone to
--      accept something the notification no longer names.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.notify_on_community_invite()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_name text;
BEGIN
  SELECT c.name INTO v_name
    FROM civic_spaces.communities c
   WHERE c.id = NEW.community_id;

  INSERT INTO civic_spaces.notifications (
    recipient_id, event_type, actor_id, actor_ids,
    reference_id, reference_excerpt, event_count, is_read, group_window
  ) VALUES (
    NEW.invitee_id, 'community_invite', NEW.inviter_id, ARRAY[NEW.inviter_id],
    NEW.id::text, v_name, 1, false, CURRENT_DATE
  );

  RETURN NEW;
END;
$$;

-- 🔴 C5: revoke beside the CREATE. A trigger function does not need EXECUTE for
--    the trigger to fire — Postgres checks that at CREATE TRIGGER time, not on
--    each fire — so revoking costs nothing and shuts the door.
REVOKE EXECUTE ON FUNCTION civic_spaces.notify_on_community_invite() FROM PUBLIC, anon;

CREATE TRIGGER community_invites_notify
    AFTER INSERT ON civic_spaces.community_invites
    FOR EACH ROW
    WHEN (NEW.status = 'pending')
    EXECUTE FUNCTION civic_spaces.notify_on_community_invite();

-- ---------------------------------------------------------------------------
-- 6. Post-verify. Row counts and read-back privileges, never a success message.
-- ---------------------------------------------------------------------------
DO $verify$
DECLARE
  v_types   integer;
  v_idx     integer;
  v_pol     integer;
  v_badgrant integer;
BEGIN
  SELECT count(*) INTO v_idx FROM pg_indexes
   WHERE schemaname = 'civic_spaces' AND indexname = 'community_invites_one_pending';
  IF v_idx <> 1 THEN
    RAISE EXCEPTION 'the partial unique index was not created — two pending invites could coexist';
  END IF;

  SELECT count(*) INTO v_pol FROM pg_policies
   WHERE schemaname = 'civic_spaces' AND tablename = 'community_invites';
  IF v_pol <> 1 THEN
    RAISE EXCEPTION 'expected exactly 1 policy on community_invites, found % — a write policy would bypass every DEFINER', v_pol;
  END IF;

  SELECT count(*) INTO v_types FROM pg_constraint
   WHERE conrelid = 'civic_spaces.notifications'::regclass
     AND conname = 'notifications_event_type_check'
     AND pg_get_constraintdef(oid) LIKE '%community_invite%';
  IF v_types <> 1 THEN
    RAISE EXCEPTION 'the notifications CHECK does not admit community_invite';
  END IF;

  SELECT count(*) INTO v_badgrant
    FROM information_schema.role_table_grants
   WHERE table_schema = 'civic_spaces'
     AND table_name = 'community_invites'
     AND grantee <> 'postgres'
     AND NOT (grantee = 'authenticated' AND privilege_type = 'SELECT');
  IF v_badgrant > 0 THEN
    RAISE EXCEPTION 'an unexpected grant exists on community_invites (% rows)', v_badgrant;
  END IF;

  IF has_table_privilege('anon', 'civic_spaces.community_invites', 'SELECT') THEN
    RAISE EXCEPTION 'anon can read community_invites — the REVOKE did not take';
  END IF;

  IF has_function_privilege('anon', 'civic_spaces.notify_on_community_invite()', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon can execute the notify trigger function — the REVOKE did not take';
  END IF;
END
$verify$;

COMMIT;
