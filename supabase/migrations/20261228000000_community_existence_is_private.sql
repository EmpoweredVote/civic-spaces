-- ============================================================================
-- A community's EXISTENCE is private — Phase 20-01 follow-up
-- 2026-12-28
--
-- Found by Task 5 step 6, which expected zero rows and got one:
--
--   GET /rest/v1/slices?geoid=eq.BRAVER_ANGELS   (no memberships at all)
--   200 [{"slice_type":"community","geoid":"BRAVER_ANGELS","current_member_count":1}]
--
-- `slices_select_authenticated` was `USING (true)`. That predates communities and
-- was harmless while every slice was a place: geographic slices are public anyway,
-- readable by `anon` through the four SECURITY DEFINER RPCs. 20261227000000 is what
-- put a row NAMING A THIRD-PARTY ORGANISATION behind it. Its own REVOKE comment
-- states the standard this failed: a community's name and tagline are not secrets,
-- but its EXISTENCE is — the PTA case is a list of parents at a named school.
--
-- Everything else about that community was already withheld and was measured so:
-- name, tagline, icon, roster, moderators, posts and replies. The leak was the
-- slices row alone — the type, the geoid, and the member count.
--
-- 🔴 `volunteer` is in the list too, so the rule survives increment A1, which flips
--    EV Volunteers' slice_type to 'community'. Without it, A1 would silently reopen
--    this the moment it ran. It also closes the same leak for EV Volunteers today.
--
-- SCOPE, measured 2026-12-28 (see 20-VERIFICATION.md for the full table):
--   * RLS here constrains exactly ONE role, `authenticated`. The ev-accounts assign
--     engine connects as `civic_spaces_app`, which holds BYPASSRLS, as do `ev_api`
--     and `service_role`; `postgres` owns the table. `anon` holds no grant at all.
--   * Four of the five reads in the app are membership-scoped. The fifth,
--     useSiblingSlices (the shard switcher), filters on (slice_type, geoid) with no
--     membership term — which is why geographic types stay unrestricted below.
--   * `posts_select_sibling_slice` and `replies_select_sibling_slice` each join
--     `slices` TWICE, and a policy subquery runs under the caller's own row
--     security. They are unaffected: reaching a restricted slice through either
--     needs membership in a slice sharing (slice_type, geoid), and a community has
--     exactly one, because C7 keeps `community` out of SPLITTABLE_SLICE_TYPES.
--     ⚠ That is load-bearing. A community with a second shard reopens it.
--   * Rehearsed in BEGIN…ROLLBACK over 3 viewers × 8 metrics: 5 of 24 cells moved,
--     all intended. Posts, replies, own slices and the one real multi-shard pair in
--     production (state:37, 2 shards) were identical throughout.
-- ============================================================================

ALTER POLICY slices_select_authenticated ON civic_spaces.slices
  USING (
    slice_type NOT IN ('community', 'volunteer')
    OR id IN (
      SELECT slice_id FROM civic_spaces.slice_members
       WHERE user_id = civic_spaces.current_user_id()
    )
  );

COMMENT ON POLICY slices_select_authenticated ON civic_spaces.slices IS
  'A place is readable by any member; a private space (community, volunteer) only by someone in it. Was USING (true) until 2026-12-28, which published the existence and member count of every community to every signed-in account.';

-- ---------------------------------------------------------------------------
-- Readback. The policy still exists, is still the only one, and is no longer
-- the blanket. Asserting on the catalog rather than on ALTER's silence.
-- ---------------------------------------------------------------------------
DO $verify$
DECLARE
  v_policies integer;
  v_qual     text;
BEGIN
  SELECT count(*) INTO v_policies
    FROM pg_policies WHERE schemaname = 'civic_spaces' AND tablename = 'slices';
  IF v_policies <> 1 THEN
    RAISE EXCEPTION 'expected exactly 1 policy on slices, found %', v_policies;
  END IF;

  SELECT qual INTO v_qual
    FROM pg_policies
   WHERE schemaname = 'civic_spaces' AND tablename = 'slices'
     AND policyname = 'slices_select_authenticated';

  IF v_qual IS NULL OR btrim(v_qual) = 'true' THEN
    RAISE EXCEPTION 'slices_select_authenticated is still the blanket policy: %', v_qual;
  END IF;

  IF v_qual NOT LIKE '%slice_members%' THEN
    RAISE EXCEPTION 'the new policy does not consult slice_members: %', v_qual;
  END IF;
END
$verify$;
