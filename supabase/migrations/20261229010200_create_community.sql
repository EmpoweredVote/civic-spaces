-- ============================================================================
-- create_community — Phase 20-02, plan 1 task 3
-- 2026-12-29
--
-- Standing up a community stops being a migration and becomes a form.
--
-- Braver Angels and EV Volunteer Team were both seeded by hand, in
-- 20261227000000, and their user-keyed rows were applied to production by an
-- agent session. Community #3 should cost a super-admin five minutes and cost
-- this repo nothing.
--
-- Design: docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md §8.2
--
-- 🔴 IT WRITES FOUR ROWS: the slice, the community, the first moderator, AND that
--    moderator's MEMBERSHIP. See the comment on the last insert; three rows makes
--    a community its own moderator cannot open.
--
-- 🔴 ONE TRANSACTION BY CONSTRUCTION. A function body is atomic, so a duplicate
--    slug or geoid raises and leaves NO ORPHAN slices ROW. Do not add an EXCEPTION
--    handler: swallowing the error is how a half-made community — a slices row with
--    no communities row, invisible to every UI and visible to the sibling-read
--    policies — would get created silently.
--
-- 🔴 THE NEW SLICE IS NOT ADDED TO PUBLIC_SLICE_TYPES OR SPLITTABLE_SLICE_TYPES.
--    A new slice type is private and unsplittable by default, which is what a
--    community wants. check:write-access 63 pins that those lists have not gained
--    'community'. ⚠ A community having exactly ONE shard is load-bearing: the two
--    sibling-read policies join slices twice and can only reach a space that shares
--    (slice_type, geoid) with one the caller belongs to. Give a community a second
--    shard and the sibling arm opens it across shards.
--
-- 🔴 icon_url IS LEFT NULL. A community with no licensed mark renders name-only;
--    that is the common case, not an error state. No third-party image is committed
--    to this public repo until Chris says written permission exists.
--
-- 🔴 ONE GENERIC 'forbidden', the precedent mod_action sets: a caller must not
--    learn from the error whether they are unknown, a member, a community
--    moderator, a platform moderator or a super-admin.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION civic_spaces.create_community(
    p_name            text,
    p_slug            text,
    p_tagline         text,
    p_first_moderator text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller       text := civic_spaces.current_user_id();
  v_geoid        text;
  v_slice_id     uuid;
  v_community_id uuid;
BEGIN
  -- 1. Authorisation. The flag is re-read here under the caller's own identity;
  --    a hidden button in the console is not an authorisation.
  IF NOT EXISTS (
    SELECT 1 FROM civic_spaces.moderators
     WHERE user_id = v_caller AND is_super_admin
  ) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF p_name IS NULL OR btrim(p_name) = '' OR p_slug IS NULL OR btrim(p_slug) = '' THEN
    RAISE EXCEPTION 'name and slug are required';
  END IF;

  IF p_first_moderator IS NULL OR btrim(p_first_moderator) = '' THEN
    RAISE EXCEPTION 'a community is created with its first moderator';
  END IF;

  -- The first moderator must be a real member. Without this the community is
  -- created un-runnable and only a second super-admin call can fix it.
  IF NOT EXISTS (
    SELECT 1 FROM civic_spaces.connected_profiles WHERE user_id = p_first_moderator
  ) THEN
    RAISE EXCEPTION 'the first moderator must be an existing member';
  END IF;

  -- 2. The geoid is derived from the slug, so the two cannot disagree, and the
  --    UNIQUE constraints on both make a duplicate raise rather than collide.
  v_geoid := upper(regexp_replace(btrim(p_slug), '[^a-zA-Z0-9]+', '_', 'g'));

  INSERT INTO civic_spaces.slices (slice_type, geoid)
  VALUES ('community', v_geoid)
  RETURNING id INTO v_slice_id;

  INSERT INTO civic_spaces.communities (slice_id, slug, name, tagline, icon_url, created_by)
  VALUES (v_slice_id, btrim(p_slug), btrim(p_name), nullif(btrim(coalesce(p_tagline, '')), ''), NULL, v_caller)
  RETURNING id INTO v_community_id;

  INSERT INTO civic_spaces.community_moderators (community_id, user_id, can_invite, granted_by)
  VALUES (v_community_id, p_first_moderator, true, v_caller);

  -- 🔴 FOUR ROWS, NOT THREE. Moderating a community is not the same as being IN
  --    one, and both policies that reach a community key on membership:
  --    `communities_select_member` scopes the communities row to the caller's own
  --    slice_members rows, and `slices_select_authenticated` does the same for the
  --    slice. Without this insert the first moderator holds a community_moderators
  --    row, can see THAT row through community_moderators_select_own, and can see
  --    nothing else -- no tab, no feed, no way in. Measured on production
  --    2026-12-29 before this line existed: member_count 0, and the policy answered
  --    FALSE for the named moderator.
  --    ⚠ And there is no second door. The invite surface that would let someone in
  --      lives INSIDE the community (design §8.3), so a community nobody can enter
  --      is a community nobody can ever enter.
  INSERT INTO civic_spaces.slice_members (user_id, slice_id)
  VALUES (p_first_moderator, v_slice_id);

  RETURN v_community_id;
END;
$$;

-- 🔴 C5: revoke beside the CREATE, from PUBLIC and anon explicitly.
REVOKE EXECUTE ON FUNCTION civic_spaces.create_community(text, text, text, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.create_community(text, text, text, text) TO authenticated;

COMMENT ON FUNCTION civic_spaces.create_community(text, text, text, text) IS
  'Stands up a community: the slices row, the communities row and its first moderator, in one transaction. Super-admin only, re-checked in the body. Raises a generic ''forbidden'' for every other caller.';

-- ---------------------------------------------------------------------------
-- Post-verify. ⚠ A REVOKE that cannot revoke does not error — it emits a NOTICE
-- and succeeds. Read the privilege back rather than trusting the statement.
-- ---------------------------------------------------------------------------
DO $verify$
BEGIN
  IF has_function_privilege('anon',
       'civic_spaces.create_community(text, text, text, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon can execute create_community — the REVOKE did not take';
  END IF;

  IF NOT has_function_privilege('authenticated',
       'civic_spaces.create_community(text, text, text, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated cannot execute create_community — the GRANT did not take';
  END IF;
END
$verify$;

COMMIT;
