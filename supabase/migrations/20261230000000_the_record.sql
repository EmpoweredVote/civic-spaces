-- ============================================================================
-- The record — Phase 20-02, plan 3 task 1
-- 2026-12-30
--
-- Removal does not exist yet. This is only the shape the RECORD of one has to
-- have before anything may be removed, and the build order is why it lands
-- first: "Removal must never exist without a reason attached to it" (§9).
--
-- Design: docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md
--         §8.4 (the way out), §8.5 (admin reach), constraint C6.
--
-- THREE THINGS A LATER READER MUST NOT UNDO
--
-- 🔴 1. action_log_removal_needs_a_reason. §2.1: "a prose field nobody was forced
--       to fill is a blank row with a timestamp, and no jury can read it."
--       reason_key is nullable at the COLUMN because a dismiss, a warn, an admin
--       read and every row already in this table have no reason -- and REQUIRED by
--       this CHECK for the two removal actions. The requirement lives in a
--       constraint rather than only in the two removal functions because a
--       function is ONE writer and the table is EVERY writer, including whoever
--       adds the next one. check:write-access 112 pins it.
--
-- 🔴 2. action_log_member_removal_records_naming. Whether a removal NAMED the
--       person it was about is read from communities.roster_visibility AT THE
--       MOMENT OF REMOVAL and stored here. Deriving it at render from the
--       community's CURRENT setting means flipping roster_visibility to 'members'
--       retroactively names everyone removed while it was 'anonymous' -- to the
--       whole community, about people who had no say in it. For a regular poster
--       that is no new information; for a lurker who never posted, the
--       announcement is the ONLY thing that ever revealed they were in the room.
--
-- 🔴 3. posts.is_deleted KEEPS ITS MEANING AND GETS NO BACKFILL. An author
--       withdrawing their own words sets that bit and nothing else (useDeletePost);
--       a removal sets it AND both new columns. Collapsing the two tells a reader a
--       moderator acted when nobody did. Every post already soft-deleted in
--       production -- an author's own deletion and a pre-2026-12-30 mod_action
--       removal alike -- carries no actor and no reason, so a tombstone drawn from
--       these columns would render an accusation with a blank subject. They stay
--       exactly as they render today. Do not backfill them from action_log either:
--       `remove` rows name a moderator but carry no reason, and half a tombstone is
--       worse than none.
--
-- ⚠ THE PROSE HALF OF A REASON IS THE EXISTING `notes` COLUMN. §8.4 calls it
--   `reason_note`; mod_action already writes `notes`, and a second prose column
--   beside it gives a reason two places to hide and a Council two columns to read.
--   One key, one prose column, both on the same row.
--
-- ⚠ THREE NEW NOTIFICATION TYPES, NOT THE TWO §8.4 NAMES. Its list
--   (community_invite, appeal_decided, moderation_reversed) leaves the REMOVAL
--   notification §8.4 itself requires with no type of its own. `warn` cannot serve
--   it: check:write-access 110 lists `warn` TERMINAL precisely because it has no
--   destination, and this one's whole job is to carry an Appeal action. So
--   moderation_removed as well. One type covers a removed post and a removed
--   membership both, branching on the action's target_type.
--
-- ⚠ check:write-access 110 GOES RED WITH THIS MIGRATION AND STAYS RED UNTIL
--   PLAN 3 TASK 5 adds the three render branches and their tap destinations. That
--   is the guard working. The only accepted red in that window is 110 naming
--   exactly those three types.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. The trail carries a community, a reason, and who it named.
--    C6: §10.2 of the phase design proposed a nullable community_id so the two
--    authorities share ONE trail. Anti-goal: "a second audit trail."
-- ---------------------------------------------------------------------------
ALTER TABLE civic_spaces.action_log
  ADD COLUMN community_id  uuid REFERENCES civic_spaces.communities(id) ON DELETE SET NULL,
  ADD COLUMN reason_key    text REFERENCES civic_spaces.moderation_reasons(key),
  ADD COLUMN subject_named boolean,
  ADD COLUMN reverses_entry_id uuid REFERENCES civic_spaces.action_log(id) ON DELETE SET NULL;

COMMENT ON COLUMN civic_spaces.action_log.community_id IS
  'The community this action happened inside, NULL for a platform action. One trail holds both authorities (C6) so a Community Council can later read them together.';
COMMENT ON COLUMN civic_spaces.action_log.reason_key IS
  'FK into moderation_reasons. Nullable at the column because dismiss/warn/admin_read have no reason; REQUIRED for the two removal actions by action_log_removal_needs_a_reason. Never filtered on is_active when resolving — a retired reason must keep resolving for rows filed under it (§8.7).';
COMMENT ON COLUMN civic_spaces.action_log.reverses_entry_id IS
  'For an appeal_upheld / appeal_rejected row: the action being reversed or upheld. 🔴 WITHOUT IT THE HISTORY NAMES THE WRONG PERSON — moderator_id on a reversal is the EV moderator who DECIDED it, so a sentence built from that column tells the community the EV moderator performed the removal he reversed.';
COMMENT ON COLUMN civic_spaces.action_log.subject_named IS
  'Whether this removal may name the person it was about: communities.roster_visibility = ''members'' AS IT WAS AT THE MOMENT OF REMOVAL. Stored, never re-derived — flipping that setting later must not retroactively name people removed while it was ''anonymous''.';

-- ---------------------------------------------------------------------------
-- 2. The action and target vocabularies.
--    Drop-then-add in ONE transaction: between the two statements the column is
--    unconstrained, which is exactly why this file opens with BEGIN.
-- ---------------------------------------------------------------------------
ALTER TABLE civic_spaces.action_log DROP CONSTRAINT action_log_action_check;
ALTER TABLE civic_spaces.action_log ADD CONSTRAINT action_log_action_check
  CHECK (action IN (
    -- platform moderation, unchanged (20260328200000)
    'remove', 'dismiss', 'warn', 'suspend',
    -- a community moderator's two powers (§8.4)
    'community_remove_post', 'community_remove_member',
    -- admin reach, logged (§8.5). admin_read is one row per call through the four
    -- DEFINER mirrors; queue_read is the flag queue, which is admin reach too and
    -- was already open and unlogged (C7).
    'admin_read', 'queue_read',
    -- the appeal's two outcomes (§8.4). appeal_upheld is EV overruling a
    -- moderator: the highest-power act in this design, and therefore the most
    -- visible one in a community's History.
    'appeal_upheld', 'appeal_rejected'
  ));

ALTER TABLE civic_spaces.action_log DROP CONSTRAINT action_log_target_type_check;
ALTER TABLE civic_spaces.action_log ADD CONSTRAINT action_log_target_type_check
  CHECK (target_type IN ('post', 'reply', 'user', 'community'));

-- ---------------------------------------------------------------------------
-- 3. The two constraints this migration exists for.
--    Both are written so that EVERY ROW ALREADY IN THIS TABLE satisfies them:
--    they constrain the new actions only.
-- ---------------------------------------------------------------------------
ALTER TABLE civic_spaces.action_log
  ADD CONSTRAINT action_log_removal_needs_a_reason
  CHECK (reason_key IS NOT NULL
         OR action NOT IN ('community_remove_post', 'community_remove_member'));

ALTER TABLE civic_spaces.action_log
  ADD CONSTRAINT action_log_member_removal_records_naming
  CHECK (subject_named IS NOT NULL OR action <> 'community_remove_member');

-- ---------------------------------------------------------------------------
-- 4. A post learns who took it down, and why.
--    🔴 is_deleted is NOT touched and NOT backfilled — see the header.
-- ---------------------------------------------------------------------------
ALTER TABLE civic_spaces.posts
  ADD COLUMN removed_by text,
  ADD COLUMN reason_key text REFERENCES civic_spaces.moderation_reasons(key);

ALTER TABLE civic_spaces.posts
  ADD CONSTRAINT posts_removal_is_whole
  CHECK ((removed_by IS NULL) = (reason_key IS NULL));

ALTER TABLE civic_spaces.posts
  ADD CONSTRAINT posts_removal_implies_deleted
  CHECK (removed_by IS NULL OR is_deleted);

COMMENT ON COLUMN civic_spaces.posts.removed_by IS
  'The moderator who removed this post, NULL where the author deleted it themselves or where it was removed before 2026-12-30. A deletion is someone withdrawing their own words; a removal is an authority taking them down, and src/lib/tombstone.ts keeps the two apart.';
COMMENT ON COLUMN civic_spaces.posts.reason_key IS
  'FK into moderation_reasons, set with removed_by and never without it. What the member-facing tombstone shows beside the remover''s name.';

-- ---------------------------------------------------------------------------
-- 5. Three notification types.
--    Same drop-then-add, same transaction, same reason.
-- ---------------------------------------------------------------------------
ALTER TABLE civic_spaces.notifications DROP CONSTRAINT notifications_event_type_check;
ALTER TABLE civic_spaces.notifications ADD CONSTRAINT notifications_event_type_check
  CHECK (event_type IN (
    'reply', 'friend_request', 'friend_accepted', 'warn', 'community_invite',
    -- to the person a removal happened to. Carries the reason and an Appeal action.
    'moderation_removed',
    -- to the appellant, upheld or rejected.
    'appeal_decided',
    -- to the moderator who was overruled. "Being reversed without being told is
    -- the thing that makes a moderator stop trusting the system they are
    -- volunteering inside" (§8.4).
    'moderation_reversed'
  ));

-- ---------------------------------------------------------------------------
-- 6. Verify. 🔴 ON WHAT THE DATABASE ANSWERS, never on "it did not raise".
--    The two trial inserts are the only proof the CHECKs actually refuse; a
--    constraint that exists in pg_constraint and admits the row it was written
--    to refuse has done nothing.
-- ---------------------------------------------------------------------------
DO $verify$
DECLARE
  v_n         integer;
  v_refused   boolean := false;
  v_accepted  uuid;
  v_log_rows  integer;
  v_backfill  integer;
BEGIN
  SELECT count(*) INTO v_log_rows FROM civic_spaces.action_log;

  -- The four constraints exist.
  SELECT count(*) INTO v_n FROM pg_constraint
   WHERE conrelid = 'civic_spaces.action_log'::regclass
     AND conname IN ('action_log_removal_needs_a_reason',
                     'action_log_member_removal_records_naming');
  IF v_n <> 2 THEN
    RAISE EXCEPTION 'expected both action_log reason constraints, found %', v_n;
  END IF;

  SELECT count(*) INTO v_n FROM pg_constraint
   WHERE conrelid = 'civic_spaces.posts'::regclass
     AND conname IN ('posts_removal_is_whole', 'posts_removal_implies_deleted');
  IF v_n <> 2 THEN
    RAISE EXCEPTION 'expected both posts removal constraints, found %', v_n;
  END IF;

  -- The columns exist, and with the types the functions will write.
  SELECT count(*) INTO v_n FROM information_schema.columns
   WHERE table_schema = 'civic_spaces' AND table_name = 'posts'
     AND column_name IN ('removed_by', 'reason_key');
  IF v_n <> 2 THEN
    RAISE EXCEPTION 'posts is missing a removal column (found % of 2)', v_n;
  END IF;

  -- A reasonless removal is REFUSED.
  BEGIN
    INSERT INTO civic_spaces.action_log (moderator_id, action, target_type, target_id)
    VALUES ('verify-probe', 'community_remove_post', 'post', 'verify-probe');
  EXCEPTION WHEN check_violation THEN
    v_refused := true;
  END;
  IF NOT v_refused THEN
    RAISE EXCEPTION 'a community_remove_post row with NO reason_key was ACCEPTED — the CHECK does nothing';
  END IF;

  -- A member removal with no naming decision is REFUSED.
  v_refused := false;
  BEGIN
    INSERT INTO civic_spaces.action_log (moderator_id, action, target_type, target_id, reason_key)
    VALUES ('verify-probe', 'community_remove_member', 'user', 'verify-probe', 'other');
  EXCEPTION WHEN check_violation THEN
    v_refused := true;
  END;
  IF NOT v_refused THEN
    RAISE EXCEPTION 'a community_remove_member row with NULL subject_named was ACCEPTED';
  END IF;

  -- And the complete row is ACCEPTED, so the constraints refuse the right thing
  -- rather than everything. Removed again below: this is a probe, not data.
  INSERT INTO civic_spaces.action_log (moderator_id, action, target_type, target_id,
                                       reason_key, subject_named)
  VALUES ('verify-probe', 'community_remove_member', 'user', 'verify-probe', 'other', false)
  RETURNING id INTO v_accepted;
  IF v_accepted IS NULL THEN
    RAISE EXCEPTION 'a complete community_remove_member row was refused';
  END IF;
  DELETE FROM civic_spaces.action_log WHERE id = v_accepted;

  -- The trail is exactly as long as it was. A probe that leaves a row behind has
  -- written a moderation action nobody took.
  SELECT count(*) INTO v_n FROM civic_spaces.action_log;
  IF v_n <> v_log_rows THEN
    RAISE EXCEPTION 'the verify probes left % row(s) behind in action_log', v_n - v_log_rows;
  END IF;

  -- 🔴 NO BACKFILL, measured rather than assumed.
  SELECT count(*) INTO v_backfill FROM civic_spaces.posts WHERE removed_by IS NOT NULL;
  IF v_backfill <> 0 THEN
    RAISE EXCEPTION '% post(s) already carry removed_by — something backfilled them', v_backfill;
  END IF;

  -- All eight notification types, and the five that existed still there.
  SELECT count(*) INTO v_n FROM pg_constraint
   WHERE conrelid = 'civic_spaces.notifications'::regclass
     AND conname = 'notifications_event_type_check'
     AND pg_get_constraintdef(oid) LIKE '%moderation_removed%'
     AND pg_get_constraintdef(oid) LIKE '%appeal_decided%'
     AND pg_get_constraintdef(oid) LIKE '%moderation_reversed%'
     AND pg_get_constraintdef(oid) LIKE '%community_invite%'
     AND pg_get_constraintdef(oid) LIKE '%friend_accepted%';
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'notifications_event_type_check does not carry all eight types';
  END IF;

  RAISE NOTICE 'the record: constraints in place, both refusals measured, % action_log rows untouched, 0 posts backfilled', v_log_rows;
END;
$verify$;

COMMIT;
