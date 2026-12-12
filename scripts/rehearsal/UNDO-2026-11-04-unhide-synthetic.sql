-- ============================================================================
-- RETIRED 2026-12-12. DO NOT RUN. This file no longer undoes anything.
--
-- It used to un-hide the thirteen seeded demo rows soft-deleted on 2026-11-04.
-- On 2026-12-12 fifteen of the seventeen synthetic rows were HARD deleted from
-- production (4 directory rows, 4 replies, 7 posts). Eleven of the thirteen ids
-- below no longer exist, so the UPDATEs that name them match zero rows and
-- report success.
--
-- 🔴 WHAT IT WOULD STILL DO IS THE ONLY HARMFUL PART. Two posts survive -- they
--    were kept because each carries a live reply written by a REAL member
--    (948304d9-d10c-4e25-a844-4bf36afcf1b4), and replies.post_id is
--    ON DELETE CASCADE, so deleting them would have destroyed that member's
--    words. They remain is_deleted = true, and running the original script
--    would un-hide BOTH of them -- including 591bfa87, the post asserting how a
--    named, living member of Congress voted. Soft delete is the only barrier in
--    front of that post, and this file was the one thing that removed it.
--
-- The two survivors, deliberately left soft-deleted:
--   591bfa87-5934-4def-b4bd-150c43cbe688  "Rep. Bucshon voted against ..."
--   e73e41ae-1e3c-4a87-878c-80929fe1a320  Medicare negotiation
--
-- Hard-deleted on 2026-12-12 and NOT recoverable by any script:
--   posts    2aa414bc 329f0078 48f99dde 688342f4 9415320f d29a542f e50974ad
--   replies  65689ac6 86374258 b53ab0b5 d9721923
--   directory rows  fake-author-...0002 / 0003 / 0004 / 0005
--
-- See docs/HANDOFF-suspension-gate-2026-12-13.md (decision 2) and
-- scripts/rehearsal/PURGE-2026-12-12-synthetic-personas.sql for what ran.
-- ============================================================================

DO $retired$
BEGIN
  RAISE EXCEPTION
    'UNDO-2026-11-04 is retired. 11 of its 13 rows were hard-deleted on 2026-12-12; the only thing it can still do is un-hide the two posts kept back, one of which makes a voting claim about a named living politician. Read the header.';
END
$retired$;
