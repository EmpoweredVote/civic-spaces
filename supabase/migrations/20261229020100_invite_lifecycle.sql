-- ============================================================================
-- The invite lifecycle — Phase 20-02, plan 2, task 3
-- 2026-12-29
--
-- Six functions: send, accept, decline, revoke, the invitee's own list, and the
-- moderator's list of what they sent.
--
-- Design: docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md §8.3
--
-- 🔴 EVERY AUTHORITY FAILURE RAISES ONE GENERIC 'forbidden', the precedent
--    mod_action sets. A caller must not learn from the error whether they are
--    unknown, a member, a community moderator, a platform moderator or a
--    super-admin. The exceptions are the three that are ACTIONABLE and disclose
--    nothing the caller does not already know: 'already a member', 'that member
--    does not exist', and the C10 notice.
--
-- 🔴 `my_community_invites` IS THE FUNCTION THE INVITATION CARD IS RENDERED FROM,
--    and it is the only way an invitee can learn anything about the community.
--    See 20261229020000's header: all three policies that reach a community key
--    on membership, and an invitee is not a member.
--
-- 🔴 EVERY TRANSITION IS A SINGLE UPDATE WITH status = 'pending' IN ITS OWN WHERE
--    CLAUSE. A SELECT-then-check-then-UPDATE is a race: two concurrent accepts
--    both pass the SELECT and both insert a membership. Only one can win a
--    conditional UPDATE, and the loser's zero rows is what raises.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Send.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.invite_to_community(
    p_community_id uuid,
    p_invitee_id   text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller    text := civic_spaces.current_user_id();
  v_slice_id  uuid;
  v_type      text;
  v_invite_id uuid;
BEGIN
  -- Authority: a moderator of THIS community holding can_invite, or any platform
  -- moderator. Re-read under the caller's own identity; a hidden button is not an
  -- authorisation.
  IF NOT EXISTS (
        SELECT 1 FROM civic_spaces.community_moderators
         WHERE community_id = p_community_id AND user_id = v_caller AND can_invite
      )
     AND NOT EXISTS (SELECT 1 FROM civic_spaces.moderators WHERE user_id = v_caller)
  THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- Suspension gate (20261213000000). THE TWELFTH PATH: this function is
  -- SECURITY DEFINER owned by postgres, which holds BYPASSRLS, so its body runs
  -- with all thirteen RESTRICTIVE suspension policies SKIPPED. The gate has to be
  -- a line inside the function -- the same line 20261229000000 added to
  -- mod_action. Same generic message as the authority check above, on purpose: a
  -- distinct one would disclose the caller's account standing.
  IF NOT connect.caller_may_write() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT s.id, s.slice_type INTO v_slice_id, v_type
    FROM civic_spaces.communities c
    JOIN civic_spaces.slices s ON s.id = c.slice_id
   WHERE c.id = p_community_id;

  IF v_slice_id IS NULL THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- 🔴 C10. See check:write-access 106 and this file's header.
  IF v_type <> 'community' THEN
    RAISE EXCEPTION 'this community is still managed elsewhere';
  END IF;

  IF p_invitee_id IS NULL OR btrim(p_invitee_id) = '' THEN
    RAISE EXCEPTION 'that member does not exist';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM civic_spaces.connected_profiles WHERE user_id = p_invitee_id
  ) THEN
    RAISE EXCEPTION 'that member does not exist';
  END IF;

  -- 🔴 ALREADY A MEMBER -- a NAMED error, not a constraint violation.
  --    ⚠ An earlier version of this comment claimed there was no unique
  --      constraint on (user_id, slice_id). That was FALSE:
  --      slice_members_user_slice_key has existed since 20260327000001. So a
  --      double membership was never reachable, and the real value of this check
  --      is that a moderator reads "already a member" instead of a raw 23505.
  --      Recorded because the false version would have justified deleting both
  --      this check and the belt-and-braces one in accept_community_invite.
  IF EXISTS (
    SELECT 1 FROM civic_spaces.slice_members
     WHERE slice_id = v_slice_id AND user_id = p_invitee_id
  ) THEN
    RAISE EXCEPTION 'already a member';
  END IF;

  -- A duplicate PENDING invite raises on community_invites_one_pending, which is
  -- the correct answer and needs no check here.
  INSERT INTO civic_spaces.community_invites (community_id, invitee_id, inviter_id)
  VALUES (p_community_id, p_invitee_id, v_caller)
  RETURNING id INTO v_invite_id;

  RETURN v_invite_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Accept.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.accept_community_invite(
    p_invite_id uuid
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller       text := civic_spaces.current_user_id();
  v_community_id uuid;
  v_slice_id     uuid;
  v_type         text;
BEGIN
  -- 🔴 THE WHOLE TRANSITION IS ONE STATEMENT. `status = 'pending'` lives in the
  --    WHERE clause, not in an IF above it: two concurrent accepts both pass a
  --    prior SELECT, and only one can win this.
  UPDATE civic_spaces.community_invites
     SET status = 'accepted', responded_at = now()
   WHERE id = p_invite_id
     AND invitee_id = v_caller
     AND status = 'pending'
  RETURNING community_id INTO v_community_id;

  IF v_community_id IS NULL THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT s.id, s.slice_type INTO v_slice_id, v_type
    FROM civic_spaces.communities c
    JOIN civic_spaces.slices s ON s.id = c.slice_id
   WHERE c.id = v_community_id;

  -- 🔴 C10, re-checked HERE and not only at invite time: the slice type could
  --    have changed between the invite and the acceptance.
  IF v_type <> 'community' THEN
    RAISE EXCEPTION 'this community is still managed elsewhere';
  END IF;

  -- 🔴 SUSPENDED ACCOUNTS CANNOT ACCEPT. `discoverable_members` hides a suspended
  --    account from SEARCH, which says nothing about an invite that already
  --    exists — it may have been sent before the suspension.
  --    ⚠ This asks connect.caller_may_write(), NOT our own is_suspended mirror.
  --      Our account_standing is a DISPLAY COPY written after connect's inside a
  --      try/catch that never rethrows, so it is sound when true and unreliable
  --      when false. connect's table is the fact. This function is also the
  --      twelfth path -- DEFINER owned by postgres, BYPASSRLS, every RESTRICTIVE
  --      suspension policy skipped -- so the gate must be a line in the body.
  IF NOT connect.caller_may_write() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- Belt and braces against a membership written by another path in between.
  IF NOT EXISTS (
    SELECT 1 FROM civic_spaces.slice_members
     WHERE slice_id = v_slice_id AND user_id = v_caller
  ) THEN
    INSERT INTO civic_spaces.slice_members (user_id, slice_id)
    VALUES (v_caller, v_slice_id);
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Decline. The same conditional transition, and no membership write.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.decline_community_invite(
    p_invite_id uuid
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller text := civic_spaces.current_user_id();
  v_id     uuid;
BEGIN
  UPDATE civic_spaces.community_invites
     SET status = 'declined', responded_at = now()
   WHERE id = p_invite_id
     AND invitee_id = v_caller
     AND status = 'pending'
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Revoke — the inviter's side of the same row.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.revoke_community_invite(
    p_invite_id uuid
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller       text := civic_spaces.current_user_id();
  v_community_id uuid;
  v_id           uuid;
BEGIN
  SELECT community_id INTO v_community_id
    FROM civic_spaces.community_invites WHERE id = p_invite_id;

  IF v_community_id IS NULL THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF NOT EXISTS (
        SELECT 1 FROM civic_spaces.community_moderators
         WHERE community_id = v_community_id AND user_id = v_caller
      )
     AND NOT EXISTS (SELECT 1 FROM civic_spaces.moderators WHERE user_id = v_caller)
  THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- Suspension gate (20261213000000). THE TWELFTH PATH: this function is
  -- SECURITY DEFINER owned by postgres, which holds BYPASSRLS, so its body runs
  -- with all thirteen RESTRICTIVE suspension policies SKIPPED. The gate has to be
  -- a line inside the function -- the same line 20261229000000 added to
  -- mod_action. Same generic message as the authority check above, on purpose: a
  -- distinct one would disclose the caller's account standing.
  IF NOT connect.caller_may_write() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  UPDATE civic_spaces.community_invites
     SET status = 'revoked', responded_at = now()
   WHERE id = p_invite_id AND status = 'pending'
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. The invitee's own pending invites — THE INVITATION CARD'S DATA.
--
--    🔴 Returns NAMES, never ids, for the moderators. The card needs a byline;
--       an id is reach the invitee has not been given.
--    🔴 Ordered by granted_at so the byline is STABLE between renders. An
--       unordered array would let "Moderated by Ada and Grace" become "Moderated
--       by Grace and Ada" on a refetch.
--    🔴 display_name and nothing else (C11 / ADR 0007).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.my_community_invites()
RETURNS TABLE (
    invite_id         uuid,
    community_id      uuid,
    community_name    text,
    community_tagline text,
    moderator_names   text[],
    inviter_name      text,
    created_at        timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller text := civic_spaces.current_user_id();
BEGIN
  RETURN QUERY
  SELECT i.id,
         c.id,
         c.name,
         c.tagline,
         COALESCE(
           (SELECT array_agg(p.display_name ORDER BY cm.granted_at, p.display_name)
              FROM civic_spaces.community_moderators cm
              JOIN civic_spaces.connected_profiles p ON p.user_id = cm.user_id
             WHERE cm.community_id = c.id),
           ARRAY[]::text[]
         ),
         COALESCE(ip.display_name, 'A moderator'),
         i.created_at
    FROM civic_spaces.community_invites i
    JOIN civic_spaces.communities c ON c.id = i.community_id
    LEFT JOIN civic_spaces.connected_profiles ip ON ip.user_id = i.inviter_id
   WHERE i.invitee_id = v_caller
     AND i.status = 'pending'
   ORDER BY i.created_at DESC, i.id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. The moderator's view of what this community has sent.
--
--    🔴 THIS FUNCTION EXISTS BECAUSE THE ONLY POLICY ON community_invites IS
--       `invitee_id = current_user_id()`. A moderator cannot read the invites
--       they SENT — found in the pre-flight scan, where the People group's hook
--       had no producer anywhere in the plan.
--    🔴 Returns `fetched` — what the paged query READ (§8.6, guards 85 and 100).
--    ⚠ A CTE, never `CREATE TEMP TABLE … ON COMMIT DROP`: that drops at COMMIT,
--      so a second call in one transaction raises 42P07. Measured in plan 1.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.community_invite_list(
    p_community_id uuid,
    p_limit        integer DEFAULT 50,
    p_offset       integer DEFAULT 0
) RETURNS TABLE (
    invite_id    uuid,
    invitee_name text,
    inviter_name text,
    status       text,
    created_at   timestamptz,
    responded_at timestamptz,
    fetched      integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller text := civic_spaces.current_user_id();
  v_limit  integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
BEGIN
  IF NOT EXISTS (
        SELECT 1 FROM civic_spaces.community_moderators
         WHERE community_id = p_community_id AND user_id = v_caller
      )
     AND NOT EXISTS (SELECT 1 FROM civic_spaces.moderators WHERE user_id = v_caller)
  THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  RETURN QUERY
  WITH page AS (
    SELECT i.id, i.invitee_id, i.inviter_id, i.status, i.created_at, i.responded_at
      FROM civic_spaces.community_invites i
     WHERE i.community_id = p_community_id
     -- `, i.id` is the tiebreaker: two invites sharing a timestamp would
     -- otherwise be free to swap places between pages.
     ORDER BY i.created_at DESC, i.id
     LIMIT v_limit OFFSET v_offset
  )
  SELECT pg.id,
         COALESCE(vp.display_name, 'Deleted member'),
         COALESCE(rp.display_name, 'Deleted member'),
         pg.status,
         pg.created_at,
         pg.responded_at,
         (SELECT count(*)::integer FROM page)
    FROM page pg
    LEFT JOIN civic_spaces.connected_profiles vp ON vp.user_id = pg.invitee_id
    LEFT JOIN civic_spaces.connected_profiles rp ON rp.user_id = pg.inviter_id
   ORDER BY pg.created_at DESC, pg.id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 7. 🔴 C5: revoke beside the CREATEs, from PUBLIC and anon explicitly.
-- ---------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION civic_spaces.invite_to_community(uuid, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.invite_to_community(uuid, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION civic_spaces.accept_community_invite(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.accept_community_invite(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION civic_spaces.decline_community_invite(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.decline_community_invite(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION civic_spaces.revoke_community_invite(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.revoke_community_invite(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION civic_spaces.my_community_invites() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.my_community_invites() TO authenticated;

REVOKE EXECUTE ON FUNCTION civic_spaces.community_invite_list(uuid, integer, integer) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.community_invite_list(uuid, integer, integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- 8. Post-verify. ⚠ A REVOKE that cannot revoke does not error — it emits a
--    NOTICE and succeeds. Read every privilege back.
-- ---------------------------------------------------------------------------
DO $verify$
DECLARE
  v_sig  text;
  v_sigs text[] := ARRAY[
    'civic_spaces.invite_to_community(uuid, text)',
    'civic_spaces.accept_community_invite(uuid)',
    'civic_spaces.decline_community_invite(uuid)',
    'civic_spaces.revoke_community_invite(uuid)',
    'civic_spaces.my_community_invites()',
    'civic_spaces.community_invite_list(uuid, integer, integer)'
  ];
BEGIN
  FOREACH v_sig IN ARRAY v_sigs LOOP
    IF has_function_privilege('anon', v_sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'anon can execute % — the REVOKE did not take', v_sig;
    END IF;
    IF NOT has_function_privilege('authenticated', v_sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'authenticated cannot execute % — the GRANT did not take', v_sig;
    END IF;
  END LOOP;
END
$verify$;

COMMIT;
