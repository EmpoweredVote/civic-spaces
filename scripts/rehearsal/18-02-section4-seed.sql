-- check:anon-read section 4 — the four authenticated viewers. SEED.
--
-- 🔴 Run 18-02-section4-teardown.sql as soon as the guard finishes. These rows are in a
-- PUBLIC slice type and are served to the anonymous internet while they exist.
--
-- geoid '9999999' is not a real place, so nothing in the app routes to it; the only
-- reader is the guard, pointed there by ANON_READ_PUBLIC_PLACE=city:9999999.
--
-- Who each viewer is, and why:
--   author-a   writes a post; the FRIEND viewer is friends with them  -> id must be REVEALED to that viewer
--   author-b   writes a post; friends with nobody                     -> id must stay NULL for that viewer
--   v-member   a member of this slice      (D-48) -> sees EVERY author's id
--   v-friend   NOT a member, friend of author-a (D-49) -> sees a's id and ONLY a's
--   v-nonmem   Connected, not a member      (D-48) -> byte-identical to anon
--   v-inform   Inform tier, holds no rows   (D-04) -> byte-identical to anon
--
-- 🔴 v-friend must NOT be a slice member. public_author_is_visible returns true on
-- membership OR friendship, so a membership row would reveal BOTH authors and D-49
-- would pass having proved nothing.
--
-- 🔴 THE IDS ARE UUID-SHAPED, AND THEY HAVE TO BE (2026-12-31). They used to read
-- 'anonread-fx-author-a'. Assertion 3d — every author of anon-visible content has a
-- UUID-shaped user_id — was added on 2026-11-04, two days AFTER the only run this
-- fixture had ever had, and section 4 did not run again until 2026-12-31. So the two
-- halves of this one guard were never compatible, and the first complete run read
-- 77 PASS / 1 FAIL with the FAIL pointing at this file. 3d is right and this file was
-- wrong: 3d is an ALLOWLIST on shape on purpose, and its own header names
-- 'anonread-fx-' among the prefixes that must NEVER be exempted, because a denylist of
-- known prefixes misses the persona invented next year.
--
-- ⚠ The price is real and is worth knowing: a UUID-shaped fixture id is no longer
-- distinguishable BY SHAPE from a real member's. Two things carry the difference
-- instead, and neither is a shape rule:
--   * every id here begins 'dddddddd-0000-0000-0000-', a reserved block no sign-in can
--     produce, and THAT is what the teardown keys on;
--   * every display_name says FIXTURE and says delete me.
-- Never widen that prefix, and never let a fixture id out of this block.

BEGIN;

INSERT INTO civic_spaces.connected_profiles (user_id, display_name, account_standing, tier) VALUES
  ('dddddddd-0000-0000-0000-0000000000a1', 'ANONREAD FIXTURE A delete me', 'active', 'connected'),
  ('dddddddd-0000-0000-0000-0000000000a2', 'ANONREAD FIXTURE B delete me', 'active', 'connected'),
  ('dddddddd-0000-0000-0000-0000000000b1', 'ANONREAD FIXTURE member',      'active', 'connected'),
  ('dddddddd-0000-0000-0000-0000000000b2', 'ANONREAD FIXTURE friend',      'active', 'connected'),
  ('dddddddd-0000-0000-0000-0000000000b3', 'ANONREAD FIXTURE nonmember',   'active', 'connected'),
  ('dddddddd-0000-0000-0000-0000000000b4', 'ANONREAD FIXTURE inform',      'active', 'inform');

INSERT INTO civic_spaces.slices (id, slice_type, geoid, sibling_index) VALUES
  ('dddddddd-0000-0000-0000-00000000f001', 'city', '9999999', 1);

INSERT INTO civic_spaces.posts (id, slice_id, user_id, title, body) VALUES
  ('dddddddd-0000-0000-0000-00000000f101', 'dddddddd-0000-0000-0000-00000000f001', 'dddddddd-0000-0000-0000-0000000000a1',
   'ANONREAD FIXTURE post by A', 'Fixture body A. Delete with 18-02-section4-teardown.sql.'),
  ('dddddddd-0000-0000-0000-00000000f102', 'dddddddd-0000-0000-0000-00000000f001', 'dddddddd-0000-0000-0000-0000000000a2',
   'ANONREAD FIXTURE post by B', 'Fixture body B. Delete with 18-02-section4-teardown.sql.');

-- Only the member viewer joins.
INSERT INTO civic_spaces.slice_members (user_id, slice_id) VALUES
  ('dddddddd-0000-0000-0000-0000000000b1', 'dddddddd-0000-0000-0000-00000000f001');

-- user_low < user_high is a CHECK constraint; '...0000a1' (author-a) < '...0000b2' (v-friend).
INSERT INTO civic_spaces.friendships (user_low, user_high, status) VALUES
  ('dddddddd-0000-0000-0000-0000000000a1', 'dddddddd-0000-0000-0000-0000000000b2', 'FRIEND');

SELECT 'profiles' AS seeded, count(*) FROM civic_spaces.connected_profiles WHERE user_id LIKE 'dddddddd-0000-0000-0000-%'
UNION ALL SELECT 'posts',   count(*) FROM civic_spaces.posts       WHERE user_id LIKE 'dddddddd-0000-0000-0000-%'
UNION ALL SELECT 'friends', count(*) FROM civic_spaces.friendships WHERE user_low LIKE 'dddddddd-0000-0000-0000-%'
UNION ALL SELECT 'members', count(*) FROM civic_spaces.slice_members WHERE user_id LIKE 'dddddddd-0000-0000-0000-%';

COMMIT;
