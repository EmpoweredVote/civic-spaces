-- ============================================================================
-- Leaving, the roster, and appointment — Phase 20-02, plan 2, task 4
-- 2026-12-29
--
-- Design: docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md §8.1, §8.6, §8.8
--
-- 🔴 THE LAST MODERATOR MAY NOT LEAVE, and this is not a theoretical tidiness.
--    Measured on production 2026-12-29 against a scratch community, with the
--    naive implementation (delete the membership, delete the moderator row):
--      moderators at creation          1
--      moderators after a naive leave  0
--      community still exists          1
--    A community with no moderator can invite nobody and appoint nobody — the
--    invite surface lives INSIDE it (§8.3) and every appointment path requires an
--    existing moderator. Only a super-admin could repair it, by hand. Both
--    `leave_community` and `remove_community_moderator` refuse.
--
-- 🔴 THE ROSTER IS AN ATTRIBUTION READ, NOT A DISCOVERY READ (§8.8). It must NOT
--    call `discoverable_members` and must NOT filter on `is_suspended`: a
--    moderator has to see a suspended member in order to act on them. The invite
--    SEARCH is the opposite and stays on that RPC (C3). The two are the new
--    readers guard 82 enumerates, one on each side, which is exactly the
--    distinction that guard exists to force. Do not "reuse the search" here.
--
-- ⚠ EVERY PAGED FUNCTION IS A CTE, never `CREATE TEMP TABLE … ON COMMIT DROP`:
--   that drops at COMMIT, so a second call in one transaction raises 42P07.
--   Measured in plan 1, where the rehearsal broke on the second call.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Leaving.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.leave_community(
    p_community_id uuid
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller   text := civic_spaces.current_user_id();
  v_slice_id uuid;
  v_type     text;
  v_is_mod   boolean;
  v_mods     integer;
BEGIN
  SELECT s.id, s.slice_type INTO v_slice_id, v_type
    FROM civic_spaces.communities c
    JOIN civic_spaces.slices s ON s.id = c.slice_id
   WHERE c.id = p_community_id;

  IF v_slice_id IS NULL THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM civic_spaces.slice_members
     WHERE slice_id = v_slice_id AND user_id = v_caller
  ) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- 🔴 C10: against a community the accounts engine still reconciles, a removed
  --    membership is re-inserted on the member's next /assign. Leaving would
  --    appear to work and silently undo itself.
  IF v_type <> 'community' THEN
    RAISE EXCEPTION 'this community is still managed elsewhere';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM civic_spaces.community_moderators
     WHERE community_id = p_community_id AND user_id = v_caller
  ) INTO v_is_mod;

  IF v_is_mod THEN
    -- 🔴 LOCK THE SET BEFORE COUNTING IT. A bare count is read-then-branch-then-
    --    delete, and two moderators leaving at the same moment both read 2, both
    --    pass the test, and both delete DIFFERENT rows -- no lock conflict, no
    --    error, and the community lands on ZERO moderators: the exact state the
    --    RED probe measured before this guard existed. FOR UPDATE makes the
    --    second transaction wait and re-read 1.
    PERFORM 1 FROM civic_spaces.community_moderators
      WHERE community_id = p_community_id FOR UPDATE;

    SELECT count(*) INTO v_mods
      FROM civic_spaces.community_moderators WHERE community_id = p_community_id;

    -- 🔴 A NAMED ERROR, not 'forbidden'. This one is ACTIONABLE and discloses
    --    nothing: the caller already knows they moderate this community, and
    --    telling them to appoint someone first is the whole point.
    IF v_mods <= 1 THEN
      RAISE EXCEPTION 'appoint another moderator before you leave';
    END IF;

    DELETE FROM civic_spaces.community_moderators
     WHERE community_id = p_community_id AND user_id = v_caller;
  END IF;

  DELETE FROM civic_spaces.slice_members
   WHERE slice_id = v_slice_id AND user_id = v_caller;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. The roster.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.community_roster(
    p_community_id uuid,
    p_search       text DEFAULT NULL,
    p_limit        integer DEFAULT 50,
    p_offset       integer DEFAULT 0
) RETURNS TABLE (
    user_id      text,
    display_name text,
    avatar_url   text,
    tier         text,
    joined_at    timestamptz,
    is_moderator boolean,
    can_invite   boolean,
    fetched      integer,
    -- 🔴 COMMUNITY-WIDE, not "how many moderators are on this page". The client
    --    was deriving it from the loaded, SEARCH-FILTERED rows, so typing a name
    --    into the roster box made a three-moderator community report one and
    --    disable "Step down" with a sentence that was simply untrue. §8.6's rule
    --    -- derive from what the query read, never from what survived a filter --
    --    applies to a count as much as to a page.
    moderator_count integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller   text := civic_spaces.current_user_id();
  v_slice_id uuid;
  v_limit    integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset   integer := greatest(coalesce(p_offset, 0), 0);
  v_term     text    := nullif(btrim(coalesce(p_search, '')), '');
  v_visibility text;
  v_is_mod   boolean;
BEGIN
  SELECT c.slice_id, c.roster_visibility INTO v_slice_id, v_visibility
    FROM civic_spaces.communities c WHERE c.id = p_community_id;

  IF v_slice_id IS NULL THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- 🔴 roster_visibility IS ENFORCED HERE, and its default is the CLOSED one.
  --    20261227000000 documents the column as "anonymous (default) = nobody but
  --    a moderator; members = any member", and both alpha communities carry the
  --    default. A roster readable by any member of an 'anonymous' community is
  --    the §8.8 anti-goal exactly: "for the PTA case that is a list of parents at
  --    a named school". The Manage tab is moderator-gated on screen, but hiding
  --    is courtesy -- this function is the authorisation, and anyone can call an
  --    RPC from a console.
  --
  -- 🔴 EVERY TABLE REFERENCE IN THIS FUNCTION IS ALIASED, and that is not style.
  --    `RETURNS TABLE (user_id text, …)` declares OUT parameters, so inside the
  --    body the bare name `user_id` is ambiguous between the OUT parameter and
  --    any column of that name — Postgres raises 42702 "column reference
  --    user_id is ambiguous" at CALL time, not at CREATE time. Measured here on
  --    2026-12-29: the function created cleanly and every caller failed. Nothing
  --    short of running it finds this.
  v_is_mod := EXISTS (
    SELECT 1 FROM civic_spaces.community_moderators cm
     WHERE cm.community_id = p_community_id AND cm.user_id = v_caller
  ) OR EXISTS (
    SELECT 1 FROM civic_spaces.moderators m WHERE m.user_id = v_caller
  );

  IF NOT v_is_mod THEN
    -- A plain member reads the roster only where the community publishes it.
    IF v_visibility IS DISTINCT FROM 'members'
       OR NOT EXISTS (
            SELECT 1 FROM civic_spaces.slice_members sm
             WHERE sm.slice_id = v_slice_id AND sm.user_id = v_caller
          )
    THEN
      RAISE EXCEPTION 'forbidden';
    END IF;
  END IF;

  RETURN QUERY
  WITH page AS (
    SELECT sm.user_id AS uid, sm.joined_at AS jat, p.display_name AS dn,
           p.avatar_url AS av, p.tier AS tr
      FROM civic_spaces.slice_members sm
      JOIN civic_spaces.connected_profiles p ON p.user_id = sm.user_id
     WHERE sm.slice_id = v_slice_id
       -- 🔴 NO is_suspended FILTER. This is attribution: a moderator must see a
       --    suspended member in order to act on them (§8.8).
       AND (v_term IS NULL OR p.display_name ILIKE '%' || v_term || '%')
     -- `, sm.user_id` is the tiebreaker, load-bearing under LIMIT/OFFSET: two
     -- members sharing a display name would otherwise be free to swap places
     -- between pages, so one is shown twice and the other never.
     ORDER BY p.display_name, sm.user_id
     LIMIT v_limit OFFSET v_offset
  )
  SELECT pg.uid, pg.dn, pg.av, pg.tr, pg.jat,
         EXISTS (SELECT 1 FROM civic_spaces.community_moderators cm
                  WHERE cm.community_id = p_community_id AND cm.user_id = pg.uid),
         COALESCE((SELECT cm.can_invite FROM civic_spaces.community_moderators cm
                    WHERE cm.community_id = p_community_id AND cm.user_id = pg.uid), false),
         -- `fetched`: what the paged query READ, before anything else happened to
         -- the rows. The only honest input to "is there another page" (§8.6).
         (SELECT count(*)::integer FROM page),
         (SELECT count(*)::integer FROM civic_spaces.community_moderators cmc
           WHERE cmc.community_id = p_community_id)
    FROM page pg
   ORDER BY pg.dn, pg.uid;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Appointment.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.appoint_community_moderator(
    p_community_id uuid,
    p_user_id      text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller   text := civic_spaces.current_user_id();
  v_slice_id uuid;
BEGIN
  SELECT c.slice_id INTO v_slice_id
    FROM civic_spaces.communities c WHERE c.id = p_community_id;

  IF v_slice_id IS NULL THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- A community moderator may appoint ONLY within their own community; a
  -- platform moderator may appoint anywhere (§8.3).
  IF NOT EXISTS (
        SELECT 1 FROM civic_spaces.community_moderators
         WHERE community_id = p_community_id AND user_id = v_caller
      )
     AND NOT EXISTS (SELECT 1 FROM civic_spaces.moderators WHERE user_id = v_caller)
  THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- Suspension gate (20261213000000). THE TWELFTH PATH: DEFINER owned by
  -- postgres (BYPASSRLS), so every RESTRICTIVE suspension policy is skipped in
  -- this body and the gate has to be a line inside it. Same generic message as
  -- the authority check, so the error discloses no account standing.
  IF NOT connect.caller_may_write() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- 🔴 The appointee must ALREADY be a member. Appointing an outsider would make
  --    someone a moderator of a room they are not in — the mirror of the defect
  --    plan 1's create_community shipped with (a moderator with no membership).
  IF NOT EXISTS (
    SELECT 1 FROM civic_spaces.slice_members
     WHERE slice_id = v_slice_id AND user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'that member is not in this community';
  END IF;

  INSERT INTO civic_spaces.community_moderators (community_id, user_id, can_invite, granted_by)
  VALUES (p_community_id, p_user_id, true, v_caller)
  ON CONFLICT (community_id, user_id) DO NOTHING;
END;
$$;

CREATE OR REPLACE FUNCTION civic_spaces.remove_community_moderator(
    p_community_id uuid,
    p_user_id      text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller text := civic_spaces.current_user_id();
  v_mods   integer;
BEGIN
  IF NOT EXISTS (
        SELECT 1 FROM civic_spaces.community_moderators
         WHERE community_id = p_community_id AND user_id = v_caller
      )
     AND NOT EXISTS (SELECT 1 FROM civic_spaces.moderators WHERE user_id = v_caller)
  THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- Suspension gate (20261213000000). THE TWELFTH PATH: DEFINER owned by
  -- postgres (BYPASSRLS), so every RESTRICTIVE suspension policy is skipped in
  -- this body and the gate has to be a line inside it. Same generic message as
  -- the authority check, so the error discloses no account standing.
  IF NOT connect.caller_may_write() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM civic_spaces.community_moderators
     WHERE community_id = p_community_id AND user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- 🔴 Lock before counting -- see leave_community. Two moderators removing each
  --    other at the same moment would otherwise both read 2 and both succeed.
  PERFORM 1 FROM civic_spaces.community_moderators
    WHERE community_id = p_community_id FOR UPDATE;

  SELECT count(*) INTO v_mods
    FROM civic_spaces.community_moderators WHERE community_id = p_community_id;

  -- 🔴 The same measured hazard as leave_community, reached by the other door.
  IF v_mods <= 1 THEN
    RAISE EXCEPTION 'a community must keep at least one moderator';
  END IF;

  DELETE FROM civic_spaces.community_moderators
   WHERE community_id = p_community_id AND user_id = p_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION civic_spaces.set_moderator_can_invite(
    p_community_id uuid,
    p_user_id      text,
    p_can_invite   boolean
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller text := civic_spaces.current_user_id();
  v_hit    integer;
BEGIN
  IF NOT EXISTS (
        SELECT 1 FROM civic_spaces.community_moderators
         WHERE community_id = p_community_id AND user_id = v_caller
      )
     AND NOT EXISTS (SELECT 1 FROM civic_spaces.moderators WHERE user_id = v_caller)
  THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- Suspension gate (20261213000000). THE TWELFTH PATH: DEFINER owned by
  -- postgres (BYPASSRLS), so every RESTRICTIVE suspension policy is skipped in
  -- this body and the gate has to be a line inside it. Same generic message as
  -- the authority check, so the error discloses no account standing.
  IF NOT connect.caller_may_write() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- 🔴 A MODERATOR MAY NOT SET THEIR OWN can_invite, or the gate is decorative:
  --    whoever turned it off is one call away from being overruled by the person
  --    they turned it off for. A PLATFORM moderator may, because their authority
  --    does not come from the community_moderators row being edited.
  IF p_user_id = v_caller
     AND NOT EXISTS (SELECT 1 FROM civic_spaces.moderators m WHERE m.user_id = v_caller)
  THEN
    RAISE EXCEPTION 'another moderator has to change your own invite permission';
  END IF;

  UPDATE civic_spaces.community_moderators
     SET can_invite = coalesce(p_can_invite, false)
   WHERE community_id = p_community_id AND user_id = p_user_id;

  GET DIAGNOSTICS v_hit = ROW_COUNT;
  IF v_hit = 0 THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3b. The moderator byline, for a MEMBER.
--
--    🔴 WHY THIS IS NOT THE ROSTER. community_roster now honours
--       roster_visibility, so a member of an 'anonymous' community cannot read
--       it -- and community_moderators_select_own returns only the caller's own
--       row. Without this, someone who accepted an invitation could no longer
--       see who moderates the space, though the invitation card had told them
--       before they joined. That is backwards.
--    🔑 It discloses strictly LESS than the card already does to a NON-member:
--       names only, no ids, no membership, no counts of anyone else.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.community_moderator_names(
    p_community_id uuid
) RETURNS text[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller   text := civic_spaces.current_user_id();
  v_slice_id uuid;
BEGIN
  SELECT c.slice_id INTO v_slice_id
    FROM civic_spaces.communities c WHERE c.id = p_community_id;

  IF v_slice_id IS NULL THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF NOT EXISTS (
        SELECT 1 FROM civic_spaces.slice_members sm
         WHERE sm.slice_id = v_slice_id AND sm.user_id = v_caller
      )
     AND NOT EXISTS (SELECT 1 FROM civic_spaces.moderators m WHERE m.user_id = v_caller)
  THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  RETURN COALESCE(
    (SELECT array_agg(p.display_name ORDER BY cm.granted_at, p.display_name)
       FROM civic_spaces.community_moderators cm
       JOIN civic_spaces.connected_profiles p ON p.user_id = cm.user_id
      WHERE cm.community_id = p_community_id),
    ARRAY[]::text[]
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. 🔴 C5: revoke beside the CREATEs.
-- ---------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION civic_spaces.community_moderator_names(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.community_moderator_names(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION civic_spaces.leave_community(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.leave_community(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION civic_spaces.community_roster(uuid, text, integer, integer) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.community_roster(uuid, text, integer, integer) TO authenticated;

REVOKE EXECUTE ON FUNCTION civic_spaces.appoint_community_moderator(uuid, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.appoint_community_moderator(uuid, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION civic_spaces.remove_community_moderator(uuid, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.remove_community_moderator(uuid, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION civic_spaces.set_moderator_can_invite(uuid, text, boolean) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.set_moderator_can_invite(uuid, text, boolean) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Post-verify. Read every privilege back.
-- ---------------------------------------------------------------------------
DO $verify$
DECLARE
  v_sig  text;
  v_sigs text[] := ARRAY[
    'civic_spaces.leave_community(uuid)',
    'civic_spaces.community_moderator_names(uuid)',
    'civic_spaces.community_roster(uuid, text, integer, integer)',
    'civic_spaces.appoint_community_moderator(uuid, text)',
    'civic_spaces.remove_community_moderator(uuid, text)',
    'civic_spaces.set_moderator_can_invite(uuid, text, boolean)'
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
