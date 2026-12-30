-- ============================================================================
-- A community's History — Phase 20-02, plan 3 task 4
-- 2026-12-30
--
-- "A community's own members can see what its moderators have done, and why"
-- (goal 4). §8.1: it is THE SAME SURFACE the moderator sees — "the moderator's
-- view adds the controls, not the facts."
--
-- Design: docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md §8.4, §8.5
-- Depends on: 20261230000000_the_record.sql, 20261230000100_community_removal.sql
--
-- 🔴 ONE FUNCTION, TWO ARMS, AND THE ARM IS CHOSEN BY THE CALLER'S OWN AUTHORITY
--    — never by an argument. A mode the client picks is a privilege the client
--    picks. `v_privileged` is resolved here, under current_user_id(), and the
--    projection branches on it.
--
-- 🔴 THE NAME IS WITHHELD SERVER-SIDE. A client that receives a name and
--    declines to paint it has already leaked it to anyone with a network tab —
--    the same reason the discovery filter had to move inside
--    `discoverable_members` (CA_0749) rather than stay a client `.not(...)`.
--    check:write-access 115 pins the sentence; 116 pins this.
--
-- 🔴 IT READS THE STORED FLAG, NOT communities.roster_visibility. The naming
--    decision was made at the moment of removal and written to
--    action_log.subject_named. Reading the CURRENT setting here would mean
--    flipping roster_visibility to 'members' retroactively names everyone
--    removed while it was 'anonymous' — to the whole community, about people who
--    had no say in it. `roster_visibility` deliberately does not appear below.
--
-- 🔴 ADMIN READS COLLAPSE PER ADMIN PER UTC DAY, AND `fetched` IS THE COUNT
--    BEFORE THE COLLAPSE. One visible entry per open would let an admin flood a
--    community's History by navigating back and forth, burying a moderator's
--    removals under the admin's own footsteps (§8.5). But paging on what
--    SURVIVED the collapse is `check:write-access` 85 all over again with a
--    collapse instead of a filter: fifty rows read, twelve rendered, and "a short
--    page is the last page" stops the trail at the first busy day. So the page is
--    cut first, `fetched` counts what the page READ, and the collapse happens
--    after.
--
-- ⚠ THE TRAIL ITSELF KEEPS EVERY ROW. The collapse is display-only and belongs
--   to this member-facing function; `admin_action_trail` (task 7) returns the
--   ungrouped rows, because the Council reads the trail and a gap in it is the
--   thing an audit cannot recover.
--
-- ⚠ A CTE, NOT A TEMP TABLE. Plan 1's `admin_list_communities` used
--   CREATE TEMP TABLE … ON COMMIT DROP and raised 42P07 on a second call inside
--   one transaction.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION civic_spaces.community_history(
    p_community_id uuid,
    p_limit        integer DEFAULT 50,
    p_offset       integer DEFAULT 0
)
RETURNS TABLE (
  entry_id            uuid,
  action              text,
  actor_name          text,
  subject_name        text,
  -- 🔴 ON A REVERSAL, THE PERSON WHOSE ACTION WAS REVERSED. `actor_name` is
  --    the EV moderator who DECIDED the appeal; naming them as the remover told
  --    a community, by name, that EV performed the removal it had just undone.
  reversed_actor_name text,
  -- 🔴 AND WHAT KIND OF THING IT WAS. One action covers both branches, so
  --    without this a restored POST was announced as a reinstated MEMBER.
  target_type         text,
  reason_label        text,
  reason_note         text,
  created_at          timestamptz,
  viewer_is_moderator boolean,
  fetched             integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller     text := civic_spaces.current_user_id();
  v_slice_id   uuid;
  v_privileged boolean;
  v_limit      integer := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
BEGIN
  SELECT c.slice_id INTO v_slice_id
    FROM civic_spaces.communities c
   WHERE c.id = p_community_id;

  IF v_slice_id IS NULL THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- Who may see the controls, and the names behind the unnaming.
  v_privileged :=
       EXISTS (SELECT 1 FROM civic_spaces.community_moderators
                WHERE community_id = p_community_id AND user_id = v_caller)
    OR EXISTS (SELECT 1 FROM civic_spaces.moderators WHERE user_id = v_caller);

  -- Who may see the surface at all: any member of the community, plus everyone
  -- above. A non-member learns nothing, not even that the community exists.
  IF NOT v_privileged
     AND NOT EXISTS (SELECT 1 FROM civic_spaces.slice_members
                      WHERE slice_id = v_slice_id AND user_id = v_caller)
  THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  RETURN QUERY
  WITH page AS (
    -- 🔴 THE PAGE IS CUT HERE, BEFORE ANY COLLAPSING.
    SELECT al.*
      FROM civic_spaces.action_log al
     WHERE al.community_id = p_community_id
     ORDER BY al.created_at DESC, al.id DESC
     LIMIT v_limit OFFSET GREATEST(COALESCE(p_offset, 0), 0)
  ),
  read_count AS (SELECT count(*)::integer AS n FROM page),
  collapsed AS (
    -- Everything that is not an admin read passes through untouched...
    SELECT * FROM (
      SELECT p.* FROM page p WHERE p.action NOT IN ('admin_read', 'queue_read')
    ) kept
    UNION ALL
    -- ...and the reads collapse to one row per administrator per UTC day.
    -- ⚠ THE SUBQUERY IS NOT TIDYING. A DISTINCT ON needs its own ORDER BY, and
    --   a bare ORDER BY on the right-hand side of a UNION ALL binds to the WHOLE
    --   union instead -- which is a `missing FROM-clause entry` at best and a
    --   silently wrong winner at worst.
    SELECT * FROM (
      SELECT DISTINCT ON (p.moderator_id, (p.created_at AT TIME ZONE 'UTC')::date) p.*
        FROM page p
       WHERE p.action IN ('admin_read', 'queue_read')
       ORDER BY p.moderator_id, (p.created_at AT TIME ZONE 'UTC')::date, p.created_at DESC
    ) reads
  )
  SELECT
    c.id,
    c.action,
    -- 🔴 THE ACTOR IS NAMED ONLY WHERE THE SENTENCE NAMES HIM. historyLine
    --    paints actorName in exactly two branches -- the two community_remove_*
    --    actions, where the actor is the community’s OWN moderator and naming
    --    them is the point. Everything else speaks for the institution
    --    (“Empowered.vote restored a post…”, “An Empowered.vote administrator
    --    read this community”), because the responsibility is the platform’s
    --    and not one employee’s.
    --
    --    Sending the display name anyway told every member of the community --
    --    and the moderator who had just been overruled -- which named EV staffer
    --    acted inside it, to anyone with a Network tab. A client that receives a
    --    name and declines to paint it has already leaked it: this file’s own
    --    header says so, twelve lines in. Found in the 20-03 review.
    --
    -- 🔑 THE SUPER-ADMIN TRAIL IS UNTOUCHED. admin_action_trail is a different
    --    function, ungrouped and named, for the people accountable for the
    --    reach. This is the member-facing surface.
    CASE WHEN c.action IN ('community_remove_member', 'community_remove_post')
         THEN ap.display_name END,
    -- 🔴 THE UNNAMING, AND IT IS THE WHOLE OF THE DECISION. NULL to a member of
    --    a community that chose an anonymous roster; the name to anyone who
    --    holds the controls. Read from the STORED flag — see the header.
    CASE
      WHEN c.action <> 'community_remove_member' THEN NULL
      WHEN v_privileged OR c.subject_named THEN sp.display_name
      ELSE NULL
    END,
    rap.display_name,
    c.target_type,
    -- Resolved WITHOUT is_active: a retired reason must keep resolving for the
    -- rows already filed under it (§8.7). This is the resolver, not the picker.
    mr.label,
    c.notes,
    c.created_at,
    v_privileged,
    (SELECT n FROM read_count)
  FROM collapsed c
  LEFT JOIN civic_spaces.connected_profiles ap ON ap.user_id = c.moderator_id
  LEFT JOIN civic_spaces.connected_profiles sp
         ON sp.user_id = c.target_id AND c.target_type = 'user'
  LEFT JOIN civic_spaces.moderation_reasons mr ON mr.key = c.reason_key
  -- The action this one reverses, and the moderator who made it.
  LEFT JOIN civic_spaces.action_log ra           ON ra.id = c.reverses_entry_id
  LEFT JOIN civic_spaces.connected_profiles rap  ON rap.user_id = ra.moderator_id
  ORDER BY c.created_at DESC, c.id DESC;
END;
$$;

REVOKE EXECUTE ON FUNCTION civic_spaces.community_history(uuid, integer, integer) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.community_history(uuid, integer, integer) TO authenticated;

DO $verify$
BEGIN
  IF has_function_privilege('anon', 'civic_spaces.community_history(uuid, integer, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon can execute community_history — the REVOKE did not take';
  END IF;
  IF NOT has_function_privilege('authenticated', 'civic_spaces.community_history(uuid, integer, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated cannot execute community_history — the GRANT did not take';
  END IF;
END;
$verify$;

COMMIT;
