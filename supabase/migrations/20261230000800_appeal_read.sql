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

COMMIT;
