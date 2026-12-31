-- Phase 20-03 rehearsal: appeal_read_post, eight arms.
--
-- Run it:  bash scripts/rehearsal/rehearse.sh scripts/rehearsal/20-03-appeal-read-arms.sql
--
-- 🔴 AGAINST PRODUCTION, INSIDE ONE TRANSACTION THAT ALWAYS ROLLS BACK. The
--    runner replays NO migrations: all ten of 20-02 and 20-03 were applied on
--    2026-12-31, so these arms now read the schema production actually has.
--    That is the stronger test, and it is the one that caught A8 — the repo
--    read as fixed while the database was not, because the fix had been
--    edited into an already-applied file. Pass a migration path to the runner
--    only for one you have NOT applied yet.
--
-- 🔴 EVERY ACTOR AND EVERY ROW IS SCRATCH (scr-*, SCRATCH_RW). No production
--    user id is read or written, which is what makes this file committable to
--    a PUBLIC repo at all.

CREATE TEMP TABLE arm_results (arm text, outcome text, detail text) ON COMMIT DROP;
CREATE TEMP TABLE fx (k text PRIMARY KEY, v text) ON COMMIT DROP;

DO $setup$
DECLARE
  v_slice     uuid;
  v_community uuid;
  v_post      uuid;
  v_post2     uuid;
  v_entry     uuid;
  v_entry2    uuid;
  v_entry3    uuid;
  v_appeal1   uuid;
  v_appeal2   uuid;
  v_appeal3   uuid;
  v_reason    text;
BEGIN
  SELECT key INTO v_reason FROM civic_spaces.moderation_reasons
   WHERE is_active AND 'removal' = ANY(applies_to) ORDER BY sort_order LIMIT 1;
  IF v_reason IS NULL THEN RAISE EXCEPTION 'no active post reason to file under'; END IF;

  INSERT INTO civic_spaces.connected_profiles (user_id, display_name) VALUES
    ('scr-mod-a',   'Scratch Platform Mod A'),
    ('scr-mod-b',   'Scratch Platform Mod B'),
    ('scr-commod',  'Scratch Community Mod'),
    ('scr-member',  'Scratch Member'),
    ('scr-author',  'Scratch Author');

  INSERT INTO civic_spaces.moderators (user_id, granted_by) VALUES
    ('scr-mod-a', 'scr-mod-a'), ('scr-mod-b', 'scr-mod-a');

  INSERT INTO civic_spaces.slices (slice_type, geoid) VALUES ('community', 'SCRATCH_RW')
    RETURNING id INTO v_slice;
  INSERT INTO civic_spaces.communities (slice_id, slug, name, created_by)
    VALUES (v_slice, 'scratch-rw', 'Scratch Room', 'scr-mod-a')
    RETURNING id INTO v_community;

  INSERT INTO civic_spaces.slice_members (user_id, slice_id) VALUES
    ('scr-author', v_slice), ('scr-member', v_slice), ('scr-commod', v_slice);
  INSERT INTO civic_spaces.community_moderators (community_id, user_id, granted_by)
    VALUES (v_community, 'scr-commod', 'scr-mod-a');

  -- Fixture 1: a removed post with a PENDING appeal.
  INSERT INTO civic_spaces.posts (slice_id, user_id, title, body, is_deleted, removed_by, reason_key)
    VALUES (v_slice, 'scr-author', 'Scratch title', 'SCRATCH-BODY-ONE', true, 'scr-commod', v_reason)
    RETURNING id INTO v_post;
  INSERT INTO civic_spaces.action_log (moderator_id, action, target_type, target_id, community_id, reason_key)
    VALUES ('scr-commod', 'community_remove_post', 'post', v_post::text, v_community, v_reason)
    RETURNING id INTO v_entry;
  INSERT INTO civic_spaces.appeals (action_log_id, appellant_id, statement)
    VALUES (v_entry, 'scr-author', 'I was quoting it to argue against it.')
    RETURNING id INTO v_appeal1;

  -- Fixture 2: a MEMBER removal with a pending appeal. No post to read.
  INSERT INTO civic_spaces.action_log (moderator_id, action, target_type, target_id, community_id, reason_key, subject_named)
    VALUES ('scr-commod', 'community_remove_member', 'user', 'scr-member', v_community, v_reason, true)
    RETURNING id INTO v_entry2;
  INSERT INTO civic_spaces.appeals (action_log_id, appellant_id)
    VALUES (v_entry2, 'scr-member')
    RETURNING id INTO v_appeal2;

  -- Fixture 3: a removed post whose appeal is already DECIDED.
  INSERT INTO civic_spaces.posts (slice_id, user_id, body, is_deleted, removed_by, reason_key)
    VALUES (v_slice, 'scr-author', 'SCRATCH-BODY-TWO', true, 'scr-commod', v_reason)
    RETURNING id INTO v_post2;
  INSERT INTO civic_spaces.action_log (moderator_id, action, target_type, target_id, community_id, reason_key)
    VALUES ('scr-commod', 'community_remove_post', 'post', v_post2::text, v_community, v_reason)
    RETURNING id INTO v_entry3;
  INSERT INTO civic_spaces.appeals (action_log_id, appellant_id, status, decided_by, decided_at, decision_note)
    VALUES (v_entry3, 'scr-author', 'rejected', 'scr-mod-a', now(), 'Stands.')
    RETURNING id INTO v_appeal3;

  INSERT INTO fx VALUES
    ('post', v_post::text), ('appeal1', v_appeal1::text),
    ('appeal2', v_appeal2::text), ('appeal3', v_appeal3::text);
END;
$setup$;

-- ── A1  the happy path: a platform moderator reads the post under appeal ─────
DO $a1$
DECLARE r record; n int; logged int;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', 'scr-mod-a')::text, true);
  SELECT count(*) INTO n FROM civic_spaces.appeal_read_post((SELECT v FROM fx WHERE k='appeal1')::uuid);
  SELECT * INTO r FROM civic_spaces.appeal_read_post((SELECT v FROM fx WHERE k='appeal1')::uuid);
  SELECT count(*) INTO logged FROM civic_spaces.action_log
   WHERE action = 'appeal_read' AND target_id = (SELECT v FROM fx WHERE k='post') AND moderator_id = 'scr-mod-a';
  INSERT INTO arm_results VALUES ('A1 platform moderator, pending post appeal',
    CASE WHEN n = 1 AND r.body = 'SCRATCH-BODY-ONE' AND logged = 2 THEN 'OK' ELSE 'OK - WRONG' END,
    format('rows=%s body=%s logged=%s (2 expected: this arm called it TWICE)', n, r.body, logged));
EXCEPTION WHEN OTHERS THEN
  INSERT INTO arm_results VALUES ('A1 platform moderator, pending post appeal', 'OK - WRONG', 'raised: ' || SQLERRM);
END;
$a1$;

-- ── A2  an ordinary member of the community ──────────────────────────────────
DO $a2$
DECLARE n int;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', 'scr-member')::text, true);
  SELECT count(*) INTO n FROM civic_spaces.appeal_read_post((SELECT v FROM fx WHERE k='appeal1')::uuid);
  INSERT INTO arm_results VALUES ('A2 ordinary member', 'OK - WRONG', format('returned %s rows', n));
EXCEPTION WHEN OTHERS THEN
  INSERT INTO arm_results VALUES ('A2 ordinary member',
    CASE WHEN SQLERRM = 'forbidden' THEN 'OK' ELSE 'OK - WRONG' END, 'raised: ' || SQLERRM);
END;
$a2$;

-- ── A3  the community's OWN moderator — often the person appealed against ────
DO $a3$
DECLARE n int;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', 'scr-commod')::text, true);
  SELECT count(*) INTO n FROM civic_spaces.appeal_read_post((SELECT v FROM fx WHERE k='appeal1')::uuid);
  INSERT INTO arm_results VALUES ('A3 community moderator', 'OK - WRONG', format('returned %s rows', n));
EXCEPTION WHEN OTHERS THEN
  INSERT INTO arm_results VALUES ('A3 community moderator',
    CASE WHEN SQLERRM = 'forbidden' THEN 'OK' ELSE 'OK - WRONG' END, 'raised: ' || SQLERRM);
END;
$a3$;

-- ── A4  an appeal that has already been decided ──────────────────────────────
DO $a4$
DECLARE n int;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', 'scr-mod-a')::text, true);
  SELECT count(*) INTO n FROM civic_spaces.appeal_read_post((SELECT v FROM fx WHERE k='appeal3')::uuid);
  INSERT INTO arm_results VALUES ('A4 decided appeal', 'OK - WRONG', format('returned %s rows', n));
EXCEPTION WHEN OTHERS THEN
  INSERT INTO arm_results VALUES ('A4 decided appeal',
    CASE WHEN SQLERRM = 'forbidden' THEN 'OK' ELSE 'OK - WRONG' END, 'raised: ' || SQLERRM);
END;
$a4$;

-- ── A5  an appeal against a MEMBER removal — there is no post ────────────────
DO $a5$
DECLARE n int;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', 'scr-mod-a')::text, true);
  SELECT count(*) INTO n FROM civic_spaces.appeal_read_post((SELECT v FROM fx WHERE k='appeal2')::uuid);
  INSERT INTO arm_results VALUES ('A5 member-removal appeal', 'OK - WRONG', format('returned %s rows', n));
EXCEPTION WHEN OTHERS THEN
  INSERT INTO arm_results VALUES ('A5 member-removal appeal',
    CASE WHEN SQLERRM = 'forbidden' THEN 'OK' ELSE 'OK - WRONG' END, 'raised: ' || SQLERRM);
END;
$a5$;

-- ── A6  a SECOND moderator reads the same evidence: a SECOND row ─────────────
DO $a6$
DECLARE n int; total int; distinct_mods int;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', 'scr-mod-b')::text, true);
  SELECT count(*) INTO n FROM civic_spaces.appeal_read_post((SELECT v FROM fx WHERE k='appeal1')::uuid);
  SELECT count(*), count(DISTINCT moderator_id) INTO total, distinct_mods
    FROM civic_spaces.action_log
   WHERE action = 'appeal_read' AND target_id = (SELECT v FROM fx WHERE k='post');
  INSERT INTO arm_results VALUES ('A6 second moderator, same post',
    CASE WHEN n = 1 AND total = 3 AND distinct_mods = 2 THEN 'OK' ELSE 'OK - WRONG' END,
    format('rows=%s trail_rows=%s distinct_moderators=%s', n, total, distinct_mods));
EXCEPTION WHEN OTHERS THEN
  INSERT INTO arm_results VALUES ('A6 second moderator, same post', 'OK - WRONG', 'raised: ' || SQLERRM);
END;
$a6$;

-- ── A7  the post is GONE: refuse, and do not record a read of nothing ───────
DO $a7$
DECLARE n int; before int; after_n int;
BEGIN
  SELECT count(*) INTO before FROM civic_spaces.action_log
   WHERE action = 'appeal_read' AND target_id = (SELECT v FROM fx WHERE k='post');
  DELETE FROM civic_spaces.posts WHERE id = (SELECT v FROM fx WHERE k='post')::uuid;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', 'scr-mod-a')::text, true);
  BEGIN
    SELECT count(*) INTO n FROM civic_spaces.appeal_read_post((SELECT v FROM fx WHERE k='appeal1')::uuid);
  EXCEPTION WHEN OTHERS THEN n := -1;
  END;
  SELECT count(*) INTO after_n FROM civic_spaces.action_log
   WHERE action = 'appeal_read' AND target_id = (SELECT v FROM fx WHERE k='post');
  INSERT INTO arm_results VALUES ('A7 the post is gone',
    CASE WHEN n = -1 AND after_n = before THEN 'OK' ELSE 'OK - WRONG' END,
    format('rows=%s (-1 means it refused) trail before=%s after=%s', n, before, after_n));
END;
$a7$;
-- ── A8  the member-facing History: institutional sentences carry NO EV name ─
DO $a8$
DECLARE v_c uuid; ev_named int; mod_named int;
BEGIN
  SELECT id INTO v_c FROM civic_spaces.communities WHERE slug = 'scratch-rw';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', 'scr-member')::text, true);
  SELECT
    count(*) FILTER (WHERE h.action IN ('appeal_read','admin_read','queue_read','appeal_upheld','appeal_rejected') AND h.actor_name IS NOT NULL),
    count(*) FILTER (WHERE h.action = 'community_remove_post' AND h.actor_name IS NOT NULL)
    INTO ev_named, mod_named
    FROM civic_spaces.community_history(v_c, 50, 0) h;
  INSERT INTO arm_results VALUES ('A8 history names the moderator, not the EV staffer',
    CASE WHEN ev_named = 0 AND mod_named >= 1 THEN 'OK' ELSE 'OK - WRONG' END,
    format('EV rows carrying a name=%s (0 wanted), community-moderator rows named=%s (>=1 wanted)', ev_named, mod_named));
EXCEPTION WHEN OTHERS THEN
  INSERT INTO arm_results VALUES ('A8 history names the moderator, not the EV staffer', 'OK - WRONG', 'raised: ' || SQLERRM);
END;
$a8$;
SELECT arm, outcome, detail FROM arm_results ORDER BY arm;
SELECT count(*) FILTER (WHERE outcome = 'OK - WRONG') AS wrong, count(*) AS arms FROM arm_results;
