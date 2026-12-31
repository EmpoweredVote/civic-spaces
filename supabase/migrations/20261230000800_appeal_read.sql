-- ============================================================================
-- The appeal read — Phase 20-03, task 1 (this section) and task 2
-- 2026-12-30
--
-- The decider stops ruling blind.
--
-- Design: docs/superpowers/specs/2026-12-30-reading-removed-content-design.md §5
-- Parent: docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md §8.4, §8.5
-- Depends on: 20261230000000_the_record.sql, 20261230000400_appeals.sql
--
-- 🔴 WHAT WAS ACTUALLY TRUE BEFORE THIS FILE, measured 2026-12-30: NO server
--    path served a removed post's words to anyone in an official capacity.
--    `get_feed_filtered` and `get_boosted_feed_filtered` blank them; the four
--    public RPCs filter `is_deleted`; `admin_community_feed` and
--    `admin_community_post` blank them for a SUPER-ADMIN too; and
--    `get_mod_queue`'s appeal branch returns NULL for body and title. The one
--    path that served them was `useThread`'s `.select('*')` — any member of the
--    community, with the link, unchecked and unlogged.
--
--    So the system did not withhold removed content. It withheld it from the
--    person with a decision to make and handed it to everyone else in the room.
--
-- 🔴 THIS IS NOT A NEW POWER, IT IS AN ASYMMETRY CLOSED. §8.5 already settled
--    the adjacent case the other way: a FLAGGED post inside a private community
--    surfaces its body to any platform moderator, and the spec's answer was
--    "the fix is not to restrict it: label each queue item with the community it
--    came from, and log the read." Same moderators, same queue, same community.
--    Remove the post and appeal, and nobody official could look.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. The record admits the read.
--
--    Written so that EVERY ROW ALREADY IN THIS TABLE satisfies it: the ten
--    existing values are carried forward unchanged and one is added.
--
--    ⚠ check:write-access 123 GOES RED THE MOMENT THIS LANDS AND STAYS RED
--      UNTIL `historyLine` HAS THE MATCHING `case`. That is the guard working:
--      an action with no sentence makes a community's History say "A moderation
--      action was recorded" and name nothing.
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
    'appeal_upheld', 'appeal_rejected',
    -- 🔑 ONE ROW PER PRESS, AND NEVER COLLAPSED. admin_read and queue_read are
    --    rendered once per admin per UTC day because an admin can flood a
    --    History by navigating back and forth. An appeal read happens once,
    --    behind a button, against one post under one pending appeal — so
    --    collapsing it would hide a SECOND moderator reading the same evidence,
    --    which is the thing a community would most want to see.
    'appeal_read'
  ));

-- ---------------------------------------------------------------------------
-- 2. The read itself.
--
--    THREE CONDITIONS, ONE REFUSAL. A caller who is not a platform moderator, an
--    appeal that is not pending, and an action that is not a post removal all
--    raise the SAME `forbidden`. Distinguishable refusals would answer "does
--    this appeal exist" and "has it been decided" to someone who may not read
--    either — the conflation `locatePost`'s `unavailable` already makes for the
--    same reason.
--
-- 🔑 PLATFORM MODERATOR, NOT SUPER-ADMIN. The people who decide appeals are
--    platform moderators: uphold_appeal and reject_appeal authorise on
--    civic_spaces.moderators. A read only a super-admin could make would leave
--    the actual deciders exactly where they were, and this is already the tier
--    the flag queue serves bodies to (§8.5, C7).
--
-- 🔑 PENDING ONLY. The window is the decision, not forever. Without it this is
--    a permanent reader of every post ever removed, which is admin reach
--    wearing an appeal's name — and admin reach has its own four functions,
--    its own flag and its own trail rows.
--
-- 🔑 NO connect.caller_may_write() GATE, deliberately. Reading is not a power
--    over anyone; the judgement already made for get_mod_queue and the four
--    admin mirrors, and recorded in check:write-access 111's own comment. A
--    suspended moderator who can still look but cannot act is the correct
--    shape, and the gate sits on uphold_appeal / reject_appeal where the acting
--    happens.
--
-- 🔴 ONE POST. Not the thread, not the feed, not the roster. If this ever grows
--    a second query the call in the spec was wrong — see §8 anti-goal 3.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.appeal_read_post(p_appeal_id uuid)
RETURNS TABLE (post_id uuid, title text, body text, created_at timestamptz)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_target       text;
  v_action       text;
  v_status       text;
  v_community_id uuid;
  v_post_id      uuid;
BEGIN
  IF NOT civic_spaces.is_moderator() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- ⚠ READ THE THREE FACTS, THEN JUDGE THEM — never filter in the WHERE and
  --   cast in the same SELECT. `target_id` is TEXT and a member removal holds a
  --   user id there, so `target_id::uuid` evaluated beside the action filter is
  --   an invalid-input error rather than a refusal, on exactly the input this
  --   function exists to refuse.
  SELECT al.target_id, al.action, a.status, al.community_id
    INTO v_target, v_action, v_status, v_community_id
    FROM civic_spaces.appeals a
    JOIN civic_spaces.action_log al ON al.id = a.action_log_id
   WHERE a.id = p_appeal_id;

  IF v_target IS NULL
     OR v_status <> 'pending'
     OR v_action <> 'community_remove_post' THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  v_post_id := v_target::uuid;

  -- 🔴 A READ OF NOTHING IS NOT A READ, AND THE RECORD MUST NOT SAY IT WAS.
  --    Log-first is right for the case it was written for -- a client that
  --    abandons the request has still left the trace -- but a missing post is
  --    knowable BEFORE the INSERT, and writing the row anyway puts
  --    “Empowered.vote read a removed post while deciding an appeal” into a
  --    community’s History about a post nobody read, on the one surface whose
  --    whole job is to be true. Measured in the 20-03 review’s fix pass: the
  --    trail went from 3 rows to 4 on a call that returned nothing.
  IF NOT EXISTS (SELECT 1 FROM civic_spaces.posts p WHERE p.id = v_post_id) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- 🔴 LOG, THEN RETURN. The admin mirrors' rule: a client that abandons the
  --    request mid-stream has still left the trace, and the trace is what makes
  --    the reach legitimate rather than merely available.
  --
  -- 🔑 UNCONDITIONAL. No `IF NOT EXISTS` day-collapse: that is what admin_read
  --    and queue_read do, for a reason that does not apply here (an admin can
  --    flood a History by navigating; this is one press against one post). A
  --    collapse would hide a second moderator reading the same evidence.
  INSERT INTO civic_spaces.action_log (moderator_id, action, target_type, target_id, community_id)
  VALUES (civic_spaces.current_user_id(), 'appeal_read', 'post', v_target, v_community_id);

  RETURN QUERY
  SELECT p.id, p.title, p.body, p.created_at
    FROM civic_spaces.posts p
   WHERE p.id = v_post_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION civic_spaces.appeal_read_post(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.appeal_read_post(uuid) TO authenticated;

DO $verify$
BEGIN
  IF has_function_privilege('anon', 'civic_spaces.appeal_read_post(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon can execute appeal_read_post — the REVOKE did not take';
  END IF;
  IF NOT has_function_privilege('authenticated', 'civic_spaces.appeal_read_post(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated cannot execute appeal_read_post — the GRANT did not take';
  END IF;
END;
$verify$;

-- ---------------------------------------------------------------------------
-- The sweep is told about it, in this file.
--
-- 🔴 A migration that adds a callable function adds its
-- `treasury.anon_execute_baseline` row HERE, not in a later repair. The weekly
-- sweep of the shared database (Mondays, 02:47 UTC) fails on any function
-- `anon` or `authenticated` can EXECUTE that is not on that list, DEFINER or
-- not — and until the row exists, a real new exposure hides behind the same
-- red. 20-01 and 20-02 both learned this afterwards: fourteen functions
-- accepted retrospectively in treasury-tracker #531, and nineteen more in
-- `20261230000750`. This one is declared on arrival.
--
-- ⚠ `signature` is the sweep's own text, ARGUMENT NAMES INCLUDED. This value
-- was read from `treasury.anon_executable_functions()` with this very file
-- applied inside `BEGIN … ROLLBACK` against production, not transcribed from
-- the `CREATE FUNCTION` header above. Renaming or retyping `p_appeal_id`, or
-- dropping the function, needs this row changed with it.
--
-- `accepted_anon_exec` is false, and that is the claim: a signed-out visitor
-- must never call this. It reads a post that a moderator took down.
-- ---------------------------------------------------------------------------
INSERT INTO treasury.anon_execute_baseline (signature, reason, accepted_anon_exec)
VALUES (
  'civic_spaces.appeal_read_post(p_appeal_id uuid)',
  'authenticated only. Three gates, all in the body: the caller must hold a civic_spaces.moderators row (civic_spaces.is_moderator()); the appeal must be pending; and the action under appeal must be community_remove_post, so a member removal cannot be used to read a post. Returns ONE post and writes its action_log row BEFORE returning, so an unrecorded read has no path.',
  false
);

DO $verify$
DECLARE v_missing text;
BEGIN
  SELECT string_agg(f.signature, ', ') INTO v_missing
    FROM treasury.anon_executable_functions() f
    LEFT JOIN treasury.anon_execute_baseline b USING (signature)
   WHERE f.signature LIKE 'civic\_spaces.%'
     AND (b.signature IS NULL OR (f.anon_exec AND NOT b.accepted_anon_exec));
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'not accepted in treasury.anon_execute_baseline: %', v_missing;
  END IF;
END;
$verify$;

COMMIT;
