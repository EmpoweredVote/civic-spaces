-- check:anon-read section 4 — TEARDOWN. Written before the seed, on purpose.
--
-- 🔴 The seed puts rows in a PUBLIC slice type, so while they exist `get_public_feed`
-- serves them to the anonymous internet. That is the whole point (section 4 tests the
-- real HTTP path) and it is also exactly how nine synthetic demo posts came to be public
-- in federal:US for two days. Run this the moment the guard finishes. Never leave it.
--
-- Everything is keyed to the reserved id block 'dddddddd-0000-0000-0000-' and geoid
-- '9999999', which belong to no real place and no real member. The ids became
-- UUID-SHAPED on 2026-12-31 so that assertion 3d could pass — see the seed's header for
-- why, and for why that makes this reserved prefix the only thing separating a fixture
-- row from a real one. It is deliberately wider than the seed needs: it also sweeps the
-- slice, post and reply ids, so a row added to the seed later is still reached here.
--
-- 🔴 The old ids were 'anonread-fx-%'. Those DELETEs are kept below, and are to be kept:
-- a run that was interrupted before 2026-12-31 could still have left such a row public,
-- and a teardown that stops looking for yesterday's fixture is how one survives.

BEGIN;

DELETE FROM civic_spaces.replies
  WHERE user_id LIKE 'dddddddd-0000-0000-0000-%' OR user_id LIKE 'anonread-fx-%';
DELETE FROM civic_spaces.posts
  WHERE user_id LIKE 'dddddddd-0000-0000-0000-%' OR user_id LIKE 'anonread-fx-%';
DELETE FROM civic_spaces.friendships
  WHERE user_low  LIKE 'dddddddd-0000-0000-0000-%' OR user_high LIKE 'dddddddd-0000-0000-0000-%'
     OR user_low  LIKE 'anonread-fx-%'             OR user_high LIKE 'anonread-fx-%';
DELETE FROM civic_spaces.slice_members
  WHERE user_id LIKE 'dddddddd-0000-0000-0000-%' OR user_id LIKE 'anonread-fx-%';
DELETE FROM civic_spaces.slice_members
  WHERE slice_id IN (SELECT id FROM civic_spaces.slices WHERE geoid = '9999999');
DELETE FROM civic_spaces.posts
  WHERE slice_id IN (SELECT id FROM civic_spaces.slices WHERE geoid = '9999999');
DELETE FROM civic_spaces.slices  WHERE geoid = '9999999';
DELETE FROM civic_spaces.connected_profiles
  WHERE user_id LIKE 'dddddddd-0000-0000-0000-%' OR user_id LIKE 'anonread-fx-%';

-- Must all be zero, inside the transaction, before it commits.
SELECT 'profiles' AS leftover, count(*) FROM civic_spaces.connected_profiles
  WHERE user_id LIKE 'dddddddd-0000-0000-0000-%' OR user_id LIKE 'anonread-fx-%'
UNION ALL SELECT 'posts',   count(*) FROM civic_spaces.posts
  WHERE user_id LIKE 'dddddddd-0000-0000-0000-%' OR user_id LIKE 'anonread-fx-%'
UNION ALL SELECT 'replies', count(*) FROM civic_spaces.replies
  WHERE user_id LIKE 'dddddddd-0000-0000-0000-%' OR user_id LIKE 'anonread-fx-%'
UNION ALL SELECT 'friends', count(*) FROM civic_spaces.friendships
  WHERE user_low  LIKE 'dddddddd-0000-0000-0000-%' OR user_high LIKE 'dddddddd-0000-0000-0000-%'
     OR user_low  LIKE 'anonread-fx-%'             OR user_high LIKE 'anonread-fx-%'
UNION ALL SELECT 'members', count(*) FROM civic_spaces.slice_members
  WHERE user_id LIKE 'dddddddd-0000-0000-0000-%' OR user_id LIKE 'anonread-fx-%'
UNION ALL SELECT 'slices',  count(*) FROM civic_spaces.slices WHERE geoid = '9999999';

COMMIT;
