-- The community's History speaks for the institution, and names only its own.
--
-- 🔴 WHAT THIS FIXES, AND WHY IT IS A FILE OF ITS OWN
-- `community_history` was selecting `ap.display_name` unconditionally. The
-- client paints an actor's name in exactly two branches -- the two
-- `community_remove_*` actions, where the actor is the community's OWN
-- moderator and naming them is the point. Every other row speaks for the
-- platform ("Empowered.vote restored a post...", "An Empowered.vote
-- administrator read this community"), because the responsibility is the
-- platform's and not one employee's.
--
-- Sending the name anyway told every member of that community -- and the
-- moderator who had just been overruled -- which named EV staffer acted inside
-- it, to anyone with a Network tab. **A client that receives a name and
-- declines to paint it has already leaked it.** Found in the 20-03 review.
--
-- ⚠ THE REVIEW'S FIX EDITED `20261230000300` IN PLACE, AND MIGRATIONS DO NOT
--   REPLAY. That file was applied to production on 2026-12-31 with #259, so the
--   edit would have sat in the repository looking fixed while production kept
--   the leak forever -- and a fresh clone and production would have disagreed
--   with no way to tell. The edit has been reverted there; the correction lives
--   here, where it runs. Rehearsal arm A8 is what caught it: "EV rows carrying
--   a name=3 (0 wanted)".
--
-- 🟢 Nothing had leaked when this was written: `civic_spaces.action_log` held
--    ZERO rows, so there was no platform action for the History to name. This
--    is the defect closed before its first subject, not an incident.
--
-- 🔑 THE SUPER-ADMIN TRAIL IS UNTOUCHED. `admin_action_trail` is a different
--    function, ungrouped and named, for the people accountable for the reach.
--    This is the member-facing surface.
--
-- 🔑 `CREATE OR REPLACE` on an existing function PRESERVES THE ACL, and the
--    signature is unchanged, so the `treasury.anon_execute_baseline` row added
--    by `20261230000750` still matches. The revoke is written anyway, as
--    `20261102000300` does: idempotent, and a reader should not have to query
--    the catalog to know the function is shut. The verify block asserts both.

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
DECLARE v_src text; v_missing text;
BEGIN
  IF has_function_privilege('anon', 'civic_spaces.community_history(uuid, integer, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon can execute community_history — the REVOKE did not take';
  END IF;
  IF NOT has_function_privilege('authenticated', 'civic_spaces.community_history(uuid, integer, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated cannot execute community_history — the GRANT did not take';
  END IF;

  -- The name is now CONDITIONAL. Read the body back rather than trusting that
  -- the replace took: a migration that silently did nothing and a migration
  -- that worked look identical from here. Matched on a whitespace-tolerant
  -- regex, because the pattern spans a line break in the source.
  SELECT p.prosrc INTO v_src
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'civic_spaces' AND p.proname = 'community_history';
  IF v_src IS NULL THEN
    RAISE EXCEPTION 'community_history is missing';
  END IF;
  IF v_src !~ 'THEN\s+ap\.display_name\s+END' THEN
    RAISE EXCEPTION 'community_history still names the actor unconditionally';
  END IF;
  IF v_src !~ 'community_remove_member' OR v_src !~ 'community_remove_post' THEN
    RAISE EXCEPTION 'community_history no longer names the two actions that SHOULD carry a name';
  END IF;

  -- And the signature did not move, so the baseline row still covers it.
  SELECT string_agg(f.signature, ', ') INTO v_missing
    FROM treasury.anon_executable_functions() f
    LEFT JOIN treasury.anon_execute_baseline b USING (signature)
   WHERE f.signature LIKE 'civic\_spaces.%'
     AND (b.signature IS NULL OR (f.anon_exec AND NOT b.accepted_anon_exec));
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'not accepted in treasury.anon_execute_baseline: %', v_missing;
  END IF;

  RAISE NOTICE 'community_history: the actor is named only where the sentence names him';
END;
$verify$;

COMMIT;
