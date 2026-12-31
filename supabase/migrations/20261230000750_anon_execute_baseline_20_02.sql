-- 20-02 — the way out: the nineteen callable functions, declared to the sweep.
--
-- Why this file exists, and why it is separate
-- --------------------------------------------
-- 🔴 A migration that adds a callable function adds its
-- `treasury.anon_execute_baseline` row IN THE SAME FILE (CLAUDE.md). The eight
-- migrations of this increment did not: they were written before that rule was
-- recorded in this repo, and they add nineteen functions between them. A weekly
-- sweep of the shared database (Mondays, 02:47 UTC) fails on any function `anon`
-- or `authenticated` can EXECUTE that is not on that list, DEFINER or not — so
-- without this file the sweep goes red nineteen times over, and **a real new
-- exposure would hide behind the same failure**. That is exactly what happened
-- to the fourteen community functions of 20-01 and 20-02 plan 1, which shipped
-- without rows and had to be accepted afterwards (treasury-tracker #531).
--
-- This file is the repair, not the pattern. The next migration that adds a
-- callable function carries its own row.
--
-- 🟢 The exposure itself was already correct, and this changes none of it:
-- every one of the nineteen is `anon_exec = false`, because each of the eight
-- migrations wrote `REVOKE EXECUTE … FROM PUBLIC, anon` beside its own
-- `CREATE FUNCTION`. Measured against production after the apply: the
-- anon-executable `civic_spaces` set is still exactly `get_public_feed`,
-- `get_public_post`, `get_public_replies`, `get_public_slice` and
-- `current_user_id()`. `accepted_anon_exec` is `false` on all nineteen, which is
-- the claim being recorded: **a signed-out visitor must never call any of
-- them.**
--
-- ⚠ `signature` is the sweep's own text, ARGUMENT NAMES INCLUDED. Every value
-- below was copied from `treasury.anon_executable_functions()` after the eight
-- migrations were applied, never typed from the `CREATE FUNCTION` headers.
-- Renaming or retyping an argument, or dropping a function, needs its row
-- replaced or deleted here too.

BEGIN;

INSERT INTO treasury.anon_execute_baseline (signature, reason, accepted_anon_exec)
VALUES
  -- ---------------------------------------------------------------------
  -- The four admin mirrors and the trail. A super-admin reading inside a
  -- community they are not a member of. Each body raises 'forbidden' unless
  -- civic_spaces.is_super_admin(), which reads the caller's own
  -- civic_spaces.moderators row through current_user_id().
  -- ---------------------------------------------------------------------
  ('civic_spaces.admin_action_trail(p_community_id uuid, p_limit integer, p_offset integer)',
   'authenticated only. Super-admin: the body raises ''forbidden'' unless civic_spaces.is_super_admin(). Returns one community''s moderation trail.',
   false),
  ('civic_spaces.admin_community_feed(p_community_id uuid, p_limit integer, p_cursor_at timestamp with time zone, p_cursor_id uuid)',
   'authenticated only. Super-admin: the body raises ''forbidden'' unless civic_spaces.is_super_admin(). Returns one community''s posts to a reader who is not a member.',
   false),
  ('civic_spaces.admin_community_post(p_post_id uuid)',
   'authenticated only. Super-admin: the body raises ''forbidden'' unless civic_spaces.is_super_admin(). Returns one post inside a community.',
   false),
  ('civic_spaces.admin_community_replies(p_post_id uuid, p_limit integer, p_cursor_at timestamp with time zone, p_cursor_id uuid)',
   'authenticated only. Super-admin: the body raises ''forbidden'' unless civic_spaces.is_super_admin(). Returns one post''s replies inside a community.',
   false),
  ('civic_spaces.admin_community_roster(p_community_id uuid, p_search text, p_limit integer, p_offset integer)',
   'authenticated only. Super-admin: the body raises ''forbidden'' unless civic_spaces.is_super_admin(). Returns one community''s membership and its moderators.',
   false),

  -- ---------------------------------------------------------------------
  -- Who the platform moderators are, and who may change that. Appointing and
  -- removing both require a super-admin AND connect.caller_may_write(), so a
  -- suspended super-admin cannot appoint their way back.
  -- ---------------------------------------------------------------------
  ('civic_spaces.is_super_admin()',
   'authenticated only. Caller-scoped predicate: true only where the caller''s own civic_spaces.moderators row carries is_super_admin. Takes no argument, so it can answer about nobody else.',
   false),
  ('civic_spaces.platform_moderators()',
   'authenticated only. The body raises ''forbidden'' unless the caller has a civic_spaces.moderators row. Lists the platform moderators and their tier.',
   false),
  ('civic_spaces.appoint_platform_moderator(p_user_id text, p_is_super_admin boolean)',
   'authenticated only. Two gates: connect.caller_may_write() (so a suspended account cannot appoint) and civic_spaces.is_super_admin(). Writes a civic_spaces.moderators row.',
   false),
  ('civic_spaces.remove_platform_moderator(p_user_id text)',
   'authenticated only. Two gates: connect.caller_may_write() and civic_spaces.is_super_admin(). Deletes a civic_spaces.moderators row.',
   false),

  -- ---------------------------------------------------------------------
  -- Removal, with a reason the function and the table both require.
  -- ---------------------------------------------------------------------
  ('civic_spaces.community_remove_post(p_post_id uuid, p_reason_key text, p_reason_note text)',
   'authenticated only. Three gates: connect.caller_may_write(), a civic_spaces.community_moderators row for THAT community, and a reason_key that exists in civic_spaces.moderation_reasons. Writes posts.removed_by and an action_log row the CHECK refuses without a reason.',
   false),
  ('civic_spaces.remove_community_member(p_community_id uuid, p_user_id text, p_reason_key text, p_reason_note text)',
   'authenticated only. Gates: connect.caller_may_write(), a civic_spaces.community_moderators row for THAT community, and a naming decision the action_log CHECK requires. Deletes the slice_members and community_moderators rows.',
   false),

  -- ---------------------------------------------------------------------
  -- Appeals. Filed by the person it happened to; decided by a platform
  -- moderator, never by the community moderator who acted.
  -- ---------------------------------------------------------------------
  ('civic_spaces.file_appeal(p_action_log_id uuid, p_statement text)',
   'authenticated only. Gates: connect.caller_may_write() and the caller being the SUBJECT of that action_log row. Raises ''forbidden'' for anyone else, and refuses a removal already reversed.',
   false),
  ('civic_spaces.uphold_appeal(p_appeal_id uuid, p_reason_note text)',
   'authenticated only. Two gates: connect.caller_may_write() and a civic_spaces.moderators row. Reinstates the post or the membership and records the decision.',
   false),
  ('civic_spaces.reject_appeal(p_appeal_id uuid, p_reason_note text)',
   'authenticated only. Two gates: connect.caller_may_write() and a civic_spaces.moderators row. Records the decision and leaves the removal standing.',
   false),
  ('civic_spaces.my_moderation_action(p_action_log_id uuid)',
   'authenticated only. Caller-scoped: returns the row ONLY where the caller is its subject, so it tells an appellant what happened to them and nobody what happened to anyone else.',
   false),

  -- ---------------------------------------------------------------------
  -- The community''s own record, its settings, and how a member is named in it.
  -- ---------------------------------------------------------------------
  ('civic_spaces.community_history(p_community_id uuid, p_limit integer, p_offset integer)',
   'authenticated only. Readable by a member of that community, its moderators, or a platform moderator; a non-member learns nothing, not even that the community exists.',
   false),
  ('civic_spaces.set_community_settings(p_community_id uuid, p_roster_visibility text, p_allow_member_display boolean)',
   'authenticated only. Gates: connect.caller_may_write() and a civic_spaces.community_moderators row for THAT community.',
   false),
  ('civic_spaces.set_community_display(p_community_id uuid, p_scope text)',
   'authenticated only. Gates: connect.caller_may_write() and the caller''s OWN membership of that community. A member decides how they are named in it; nobody decides it for anyone else.',
   false),
  ('civic_spaces.profile_communities(p_user_id text)',
   'authenticated only. Returns a subject''s communities only where the subject chose to publish them AND the viewer''s own relationship (membership, or friendship, per scope) permits it. A visitor is never told a private community exists.',
   false);

-- ---------------------------------------------------------------------------
-- Verify. A missing row rolls this whole file back.
-- ---------------------------------------------------------------------------
DO $$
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

  -- And the anon-executable set is still exactly the four public RPCs plus
  -- current_user_id(). Nineteen new functions arrived; none of them opened.
  SELECT count(*)::text INTO v_missing
    FROM treasury.anon_executable_functions() f
   WHERE f.signature LIKE 'civic\_spaces.%' AND f.anon_exec;
  IF v_missing <> '5' THEN
    RAISE EXCEPTION 'anon can execute % civic_spaces functions, expected 5', v_missing;
  END IF;

  RAISE NOTICE 'baseline: 19 rows added, 0 unaccepted, anon-executable set unchanged at 5';
END $$;

COMMIT;
