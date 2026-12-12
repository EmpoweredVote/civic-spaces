-- ============================================================================
-- Purge of the 2026-11-04 synthetic personas -- 15 of 17 rows.
--
-- DELETES   4 directory rows (civic_spaces.connected_profiles, fake-%)
--           4 fake replies
--           7 fake posts that carry NO reply by a real member
-- KEEPS     2 fake posts that DO carry a live reply by a real UUID member,
--           left soft-deleted (is_deleted = true). Deleting them would cascade
--           away someone's real words: replies.post_id is ON DELETE CASCADE.
--
-- The safe set is DERIVED here, not pasted, then asserted against the measured
-- count. If the data moved since measurement the transaction aborts.
-- ============================================================================
BEGIN;

DO $purge$
DECLARE
  v_safe        uuid[];
  v_entangled   uuid[];
  v_n           int;
  v_real_before int;
  v_real_after  int;
  v_parents     uuid[];
  v_bad         text;
BEGIN
  -- ---------- derive ----------
  SELECT array_agg(p.id ORDER BY p.id) INTO v_safe
  FROM civic_spaces.posts p
  WHERE p.user_id LIKE 'fake-%'
    AND NOT EXISTS (SELECT 1 FROM civic_spaces.replies r
                     WHERE r.post_id = p.id AND r.user_id NOT LIKE 'fake-%');

  SELECT array_agg(p.id ORDER BY p.id) INTO v_entangled
  FROM civic_spaces.posts p
  WHERE p.user_id LIKE 'fake-%'
    AND EXISTS (SELECT 1 FROM civic_spaces.replies r
                 WHERE r.post_id = p.id AND r.user_id NOT LIKE 'fake-%');

  IF coalesce(array_length(v_safe,1),0) <> 7 THEN
    RAISE EXCEPTION 'expected 7 safe fake posts, derived %', coalesce(array_length(v_safe,1),0);
  END IF;
  IF coalesce(array_length(v_entangled,1),0) <> 2 THEN
    RAISE EXCEPTION 'expected 2 entangled fake posts, derived %', coalesce(array_length(v_entangled,1),0);
  END IF;

  -- baseline: how many replies by REAL members exist right now
  SELECT count(*) INTO v_real_before FROM civic_spaces.replies WHERE user_id NOT LIKE 'fake-%';

  -- parents that will need their count re-derived
  SELECT array_agg(DISTINCT post_id) INTO v_parents
  FROM civic_spaces.replies WHERE user_id LIKE 'fake-%';

  RAISE NOTICE 'safe posts to delete: %', v_safe;
  RAISE NOTICE 'entangled posts KEPT: %', v_entangled;
  RAISE NOTICE 'parents needing recount: %', v_parents;

  -- ---------- delete, replies first ----------
  DELETE FROM civic_spaces.replies WHERE user_id LIKE 'fake-%';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 4 THEN RAISE EXCEPTION 'expected to delete 4 fake replies, deleted %', v_n; END IF;

  DELETE FROM civic_spaces.posts WHERE id = ANY(v_safe);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 7 THEN RAISE EXCEPTION 'expected to delete 7 fake posts, deleted %', v_n; END IF;

  DELETE FROM civic_spaces.connected_profiles WHERE user_id LIKE 'fake-%';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 4 THEN RAISE EXCEPTION 'expected to delete 4 directory rows, deleted %', v_n; END IF;

  -- ---------- recompute reply_count on affected parents, do not trust the trigger ----------
  UPDATE civic_spaces.posts p
     SET reply_count = (SELECT count(*) FROM civic_spaces.replies r
                         WHERE r.post_id = p.id AND r.is_deleted = false)
   WHERE p.id = ANY(v_parents);

  -- ---------- assertions ----------
  SELECT count(*) INTO v_real_after FROM civic_spaces.replies WHERE user_id NOT LIKE 'fake-%';
  IF v_real_after <> v_real_before THEN
    RAISE EXCEPTION 'A REAL MEMBER REPLY WAS DESTROYED: % before, % after', v_real_before, v_real_after;
  END IF;

  SELECT count(*) INTO v_n FROM civic_spaces.posts WHERE id = ANY(v_entangled) AND is_deleted = true;
  IF v_n <> 2 THEN RAISE EXCEPTION 'the 2 entangled posts are not both present and soft-deleted (found %)', v_n; END IF;

  SELECT count(*) INTO v_n FROM civic_spaces.posts WHERE user_id LIKE 'fake-%';
  IF v_n <> 2 THEN RAISE EXCEPTION 'expected exactly 2 fake posts remaining, found %', v_n; END IF;

  SELECT count(*) INTO v_n FROM civic_spaces.replies WHERE user_id LIKE 'fake-%';
  IF v_n <> 0 THEN RAISE EXCEPTION 'fake replies remain: %', v_n; END IF;

  SELECT count(*) INTO v_n FROM civic_spaces.connected_profiles WHERE user_id LIKE 'fake-%';
  IF v_n <> 0 THEN RAISE EXCEPTION 'fake directory rows remain: %', v_n; END IF;

  -- no post anywhere left with a count disagreeing with its live replies, among parents we touched
  SELECT string_agg(p.id::text, ', ') INTO v_bad
  FROM civic_spaces.posts p WHERE p.id = ANY(v_parents)
    AND p.reply_count <> (SELECT count(*) FROM civic_spaces.replies r
                           WHERE r.post_id = p.id AND r.is_deleted = false);
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'reply_count still wrong on: %', v_bad; END IF;

  -- the two kept posts must still carry the real member's live reply
  SELECT count(*) INTO v_n FROM civic_spaces.replies r
   WHERE r.post_id = ANY(v_entangled) AND r.user_id NOT LIKE 'fake-%' AND r.is_deleted = false;
  IF v_n <> 2 THEN RAISE EXCEPTION 'expected the 2 real live replies to survive, found %', v_n; END IF;

  RAISE NOTICE '---------------------------------------------';
  RAISE NOTICE 'OK: 15 rows removed (4 directory, 4 replies, 7 posts).';
  RAISE NOTICE 'OK: 2 entangled posts kept, soft-deleted, real replies intact (% real replies, unchanged).', v_real_after;
END
$purge$;

COMMIT;
