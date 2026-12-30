-- ============================================================================
-- Platform moderators and the super-admin tier — Phase 20-02, plan 1 task 2
-- 2026-12-29
--
-- WHAT THIS DOES
--
-- civic_spaces.moderators has held ZERO rows since Phase 5 shipped, so the
-- Moderation Queue has reached nobody and the shield in AppShell has rendered
-- for nobody. This seats the first two, and adds the flag that separates a
-- platform moderator from a super-admin.
--
-- Design: docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md
--         §8.1 (the role ladder), §8.5 (who holds the reach), §12.1 (who, exactly)
--
-- 🔴 THIS IS THE MIGRATION THAT HANDS OUT mod_action. That function is SECURITY
--    DEFINER owned by postgres, which holds BYPASSRLS, so its body runs with every
--    policy in this schema skipped — and its 'suspend' branch suspends an account
--    platform-wide. A row here is not "can work the queue"; it is that.
--
-- 🔴 ORDERING, AND IT IS SATISFIED: 20261229000000_mod_action_suspends_the_member
--    says in its own header "Apply this BEFORE the first moderator is seated",
--    because until it ran, the Suspend button wrote only our display mirror and
--    suspended nobody. Measured on production 2026-12-29 before writing this file:
--    mod_action's body contains connect.suspend_member → TRUE. That fix is live.
--    If you are replaying these migrations onto a fresh database, keep this order.
--
-- 🔴 THE SEED NAMES ACCOUNTS. It does NOT read public.admin_users.
--    That table holds 3 rows and means "an admin of SOMETHING at EV" — Kades,
--    chrisandrewsedu, and EmpoweredDeb, who was added 2026-11-30 for CTC. All three
--    join cleanly to connected_profiles, which is exactly what makes
--    `INSERT … SELECT FROM public.admin_users` look like the obvious seed. It would
--    have handed platform-wide suspend to an account added for another product.
--    Chris, 2026-12-29: "No on Deb, she's not intended as a Super Admin, just an
--    admin for CTC, for now."
--    ⛔ An admin added UPSTREAM must never become a moderator HERE by arriving.
--    check:write-access 98 fails if this file ever selects from that table.
--
-- 🔴 NO PRODUCTION USER ID IN THIS FILE. EmpoweredVote/civic-spaces is public, so
--    the rows are selected on display_name, the way 20261227000000 sections 4-5 do.
--    ⚠ A sub-select that matches nothing INSERTS NOTHING AND DOES NOT ERROR. The
--      verify block at the bottom is the only thing that catches a renamed account.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. The tier flag.
--    A boolean rather than a role enum, so promoting someone later is an UPDATE
--    of one column rather than a migration. Chris on chrisandrewsedu, 2026-12-29:
--    "I trust Chris Andrews enough to be a super admin. It just hasn't made sense
--    to upgrade him, yet."
-- ---------------------------------------------------------------------------
ALTER TABLE civic_spaces.moderators
  ADD COLUMN is_super_admin boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN civic_spaces.moderators.is_super_admin IS
  'Adds, on top of platform moderation: create a community, read inside any community (logged), and appoint platform moderators. Seeded once here by name, and never derived live from the platform admin table — that table answers a different question (design §12.1).';

-- ---------------------------------------------------------------------------
-- 2. The two rows. Separate statements, each naming one account, so a failure
--    names which one is missing rather than leaving a count to interpret.
-- ---------------------------------------------------------------------------
INSERT INTO civic_spaces.moderators (user_id, granted_by, is_super_admin)
SELECT user_id, 'system', true
  FROM civic_spaces.connected_profiles
 WHERE display_name = 'Kades';

INSERT INTO civic_spaces.moderators (user_id, granted_by, is_super_admin)
SELECT user_id, 'system', false
  FROM civic_spaces.connected_profiles
 WHERE display_name = 'chrisandrewsedu';

-- ---------------------------------------------------------------------------
-- 3. Post-verify. Row counts, never a success message — and the counts are
--    EXACT on both sides: too few means a sub-select matched nothing, too many
--    means someone widened the seed.
-- ---------------------------------------------------------------------------
DO $verify$
DECLARE
  v_total integer;
  v_super integer;
BEGIN
  SELECT count(*) INTO v_total FROM civic_spaces.moderators;
  IF v_total <> 2 THEN
    RAISE EXCEPTION 'expected exactly 2 moderators, found % — a display_name may have changed, or the seed was widened', v_total;
  END IF;

  SELECT count(*) INTO v_super FROM civic_spaces.moderators WHERE is_super_admin;
  IF v_super <> 1 THEN
    RAISE EXCEPTION 'expected exactly 1 super-admin, found %', v_super;
  END IF;

  -- The precondition from 20261229000000's header, asserted rather than assumed:
  -- the Suspend button these two rows unlock must already suspend the member and
  -- not merely our display mirror.
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'civic_spaces'
       AND p.proname = 'mod_action'
       AND p.prosrc LIKE '%connect.suspend_member%'
  ) THEN
    RAISE EXCEPTION 'mod_action does not call connect.suspend_member — apply 20261229000000 BEFORE seating the first moderator, or Suspend will suspend nobody';
  END IF;
END
$verify$;

COMMIT;
