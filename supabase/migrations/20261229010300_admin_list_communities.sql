-- ============================================================================
-- admin_list_communities — Phase 20-02, plan 1 task 4
-- 2026-12-29
--
-- The super-admin console lists EVERY community. A super-admin is not a member
-- of most of them, and `communities_select_member` (20261227000000) scopes that
-- table to the caller's own slice_members rows — so the list cannot be a table
-- read, and must not become one by widening that policy.
--
-- Design: docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md §8.1, §8.6
--
-- 🔴 WHY A DEFINER AND NOT A WIDER POLICY. A super-admin arm on
--    communities_select_member would put a new branch in the read path of every
--    community for every signed-in account — four weeks after `USING (true)` on
--    `slices` published a community's EXISTENCE to every signed-in account
--    (20261228000000). The blast radius of the policy edit is the whole schema;
--    the blast radius of this function is this function.
--
-- 🔴 IT RETURNS THE ROW COUNT IT READ, as `fetched`. The client must page on what
--    the query READ, never on what survived a filter: check:write-access 85 exists
--    because useMemberDirectory pages on slice_members and filters profiles
--    afterwards, so "a short page is the last page" would stop a list at the first
--    filtered row and hide everyone after it. 100 pins the same shape here.
--
-- 🔴 Member and moderator counts are computed HERE, per row, rather than returned
--    as ids for the client to count. A count is the only thing the console needs,
--    and shipping the membership of every community to the browser to compute it
--    would hand a super-admin's page a roster that no surface asked for.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION civic_spaces.admin_list_communities(
    p_search text DEFAULT NULL,
    p_limit  integer DEFAULT 50,
    p_offset integer DEFAULT 0
) RETURNS TABLE (
    id              uuid,
    slug            text,
    name            text,
    tagline         text,
    slice_id        uuid,
    member_count    bigint,
    moderator_count bigint,
    created_at      timestamptz,
    fetched         integer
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
    SELECT 1 FROM civic_spaces.moderators
     WHERE user_id = v_caller AND is_super_admin
  ) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- 🔴 A CTE, NOT A TEMP TABLE, AND THIS IS NOT A STYLE PREFERENCE. The first
  --    version of this function built `CREATE TEMP TABLE _page ON COMMIT DROP`.
  --    ON COMMIT DROP drops at COMMIT -- so a SECOND call inside one transaction
  --    fails with 42P07 "relation _page already exists". Measured on production
  --    2026-12-29: the rehearsal called this function twice and the second call
  --    raised. PostgREST runs one transaction per request, so production would
  --    have survived it; anything that calls this twice in a transaction, now or
  --    later, would not. A CTE has no catalog state to collide with, and it also
  --    removes the question of how an unqualified relation name resolves under
  --    `SET search_path = ''`.
  RETURN QUERY
  WITH page AS (
    SELECT c.id, c.slug, c.name, c.tagline, c.slice_id, c.created_at
      FROM civic_spaces.communities c
     WHERE p_search IS NULL
        OR btrim(p_search) = ''
        OR c.name ILIKE '%' || btrim(p_search) || '%'
        OR c.slug ILIKE '%' || btrim(p_search) || '%'
     -- ⚠ `, c.id` is the tiebreaker, and it is load-bearing under LIMIT/OFFSET:
     --   two communities sharing a name would otherwise be free to swap places
     --   between pages, so one is shown twice and the other never.
     ORDER BY c.name, c.id
     LIMIT v_limit OFFSET v_offset
  )
  SELECT p.id, p.slug, p.name, p.tagline, p.slice_id,
         (SELECT count(*) FROM civic_spaces.slice_members sm WHERE sm.slice_id = p.slice_id),
         (SELECT count(*) FROM civic_spaces.community_moderators cm WHERE cm.community_id = p.id),
         p.created_at,
         -- `fetched`: what the paged query READ, before anything else happened to
         -- the rows. The only honest input to "is there another page".
         (SELECT count(*)::integer FROM page)
    FROM page p
   ORDER BY p.name, p.id;
END;
$$;

-- 🔴 C5: revoke beside the CREATE, from PUBLIC and anon explicitly.
REVOKE EXECUTE ON FUNCTION civic_spaces.admin_list_communities(text, integer, integer) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.admin_list_communities(text, integer, integer) TO authenticated;

COMMENT ON FUNCTION civic_spaces.admin_list_communities(text, integer, integer) IS
  'Every community, paged and searchable, for the super-admin console. Super-admin only, re-checked in the body. Returns `fetched` — the row count the paged query read — so the client never pages on a filtered length.';

DO $verify$
BEGIN
  IF has_function_privilege('anon',
       'civic_spaces.admin_list_communities(text, integer, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon can execute admin_list_communities — the REVOKE did not take';
  END IF;

  IF NOT has_function_privilege('authenticated',
       'civic_spaces.admin_list_communities(text, integer, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated cannot execute admin_list_communities — the GRANT did not take';
  END IF;
END
$verify$;

COMMIT;
