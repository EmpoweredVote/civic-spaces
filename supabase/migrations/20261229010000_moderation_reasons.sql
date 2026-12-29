-- ============================================================================
-- The moderation vocabulary becomes a table — Phase 20-02, plan 1 task 1
-- 2026-12-29
--
-- WHAT WAS WRONG
--
-- `flags.category` was a CHECK constraint (20260328200000) and `CATEGORY_OPTIONS`
-- in ModeratorQueue.tsx was a literal TypeScript array mirroring it BY HAND.
-- Adding a category meant a migration, a deploy, and two copies free to drift
-- with nothing in the build able to see it. Chris, 2026-12-29: "we should make
-- our best guess as to the problems we will encounter and create a system that
-- is dynamic enough to respond and scale."
--
-- Design: docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md §8.7
--
-- 🔴 A ROW IS RETIRED WITH is_active = false AND NEVER DELETED. An old flags or
--    action_log row must keep resolving to the reason it was filed under. This
--    table is the substrate a Community Council would later read (§2.1), and a
--    vocabulary that rewrites history when it changes is worse than a frozen one.
--    src/lib/moderationReasons.ts keeps the two readers apart — the picker offers
--    active rows, the resolver answers for every row — and check:write-access 97
--    pins both halves.
--
-- 🔴 applies_to IS text[], NOT a single value. One reason routinely serves two
--    surfaces (harassment is a flag category AND a removal reason). The single
--    -valued alternative is two rows that must be retired in lockstep and will not be.
--
-- 🔴 AN FK, NOT A SECOND CHECK. The whole point is one copy of the vocabulary.
--
-- ⛔ NOT DYNAMIC, DELIBERATELY: who may add a reason. Super-admin only, enforced
--    by the absence of any write grant here — the same gate slice_members and
--    communities use. A per-community vocabulary would let a moderator invent a
--    category that makes removing dissent look procedural, which is the §2 failure
--    this whole design is built against. Do not "complete" this table with a
--    write policy.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. The table.
-- ---------------------------------------------------------------------------
CREATE TABLE civic_spaces.moderation_reasons (
    key         text    PRIMARY KEY,
    label       text    NOT NULL,
    applies_to  text[]  NOT NULL,
    sort_order  integer NOT NULL,
    is_active   boolean NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT moderation_reasons_applies_to_known CHECK (
      applies_to <@ ARRAY['flag', 'removal', 'appeal']::text[]
      AND cardinality(applies_to) > 0
    )
);

COMMENT ON TABLE civic_spaces.moderation_reasons IS
  'The moderation vocabulary, shared by flags, removal reasons and appeals. Writes are super-admin only, enforced by the absence of a write grant. Retire a row with is_active = false; NEVER delete one, or every historical row filed under it loses its label.';
COMMENT ON COLUMN civic_spaces.moderation_reasons.applies_to IS
  'Which surfaces may offer this reason. An array because one reason serves more than one surface, and two rows retired in lockstep will not be.';
COMMENT ON COLUMN civic_spaces.moderation_reasons.is_active IS
  'False retires a reason from the PICKER only. The resolver still reads it, so rows already filed under it keep their label.';

-- ---------------------------------------------------------------------------
-- 2. The seed: exactly the four categories the live CHECK constraint allows, so
--    nothing already in the queue changes meaning on the day this applies.
-- ---------------------------------------------------------------------------
INSERT INTO civic_spaces.moderation_reasons (key, label, applies_to, sort_order) VALUES
  ('spam',           'Spam',           ARRAY['flag', 'removal'], 10),
  ('harassment',     'Harassment',     ARRAY['flag', 'removal'], 20),
  ('misinformation', 'Misinformation', ARRAY['flag', 'removal'], 30),
  ('other',          'Other',          ARRAY['flag', 'removal'], 40);

-- ---------------------------------------------------------------------------
-- 3. flags.category stops being its own copy of the list.
--    Dropped and replaced in one transaction: between the two statements the
--    column is unconstrained, which is why this is not two migrations.
-- ---------------------------------------------------------------------------
ALTER TABLE civic_spaces.flags DROP CONSTRAINT flags_category_check;
ALTER TABLE civic_spaces.flags ADD CONSTRAINT flags_category_fkey
  FOREIGN KEY (category) REFERENCES civic_spaces.moderation_reasons(key);

-- ---------------------------------------------------------------------------
-- 4. RLS and grants. Read-only to members; nothing to anon.
--    🔴 REVOKE BEFORE GRANT, and from PUBLIC and anon explicitly. `anon` holds
--       USAGE on this schema since Phase 18, so RLS alone is one mechanism where
--       this repo's precedent is two. The vocabulary is not a secret, but the
--       default-privileges trap that made twelve public views anon-readable is
--       still in place and this is how it is kept shut.
--    ⚠ A REVOKE that cannot revoke does not error — it emits a NOTICE and
--       succeeds. Section 5 reads the privilege back rather than trusting it.
-- ---------------------------------------------------------------------------
ALTER TABLE civic_spaces.moderation_reasons ENABLE ROW LEVEL SECURITY;

CREATE POLICY "moderation_reasons_select_authenticated"
    ON civic_spaces.moderation_reasons
    FOR SELECT
    TO authenticated
    USING (true);

REVOKE ALL ON civic_spaces.moderation_reasons FROM PUBLIC, anon;
GRANT SELECT ON civic_spaces.moderation_reasons TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Post-verify. Row counts and read-back privileges, never a success message.
-- ---------------------------------------------------------------------------
DO $verify$
DECLARE
  v_rows     integer;
  v_active   integer;
  v_fk       integer;
  v_oldcheck integer;
  v_badgrant integer;
  v_orphans  integer;
BEGIN
  SELECT count(*) INTO v_rows   FROM civic_spaces.moderation_reasons;
  IF v_rows <> 4 THEN
    RAISE EXCEPTION 'expected exactly 4 moderation_reasons, found %', v_rows;
  END IF;

  SELECT count(*) INTO v_active FROM civic_spaces.moderation_reasons WHERE is_active;
  IF v_active <> 4 THEN
    RAISE EXCEPTION 'expected all 4 reasons active on seed, found %', v_active;
  END IF;

  -- The FK exists and the old CHECK is gone. Both halves: a migration that added
  -- the FK and left the CHECK would still have two copies of the vocabulary.
  SELECT count(*) INTO v_fk FROM pg_constraint
   WHERE conrelid = 'civic_spaces.flags'::regclass AND conname = 'flags_category_fkey';
  IF v_fk <> 1 THEN
    RAISE EXCEPTION 'flags_category_fkey was not created';
  END IF;

  SELECT count(*) INTO v_oldcheck FROM pg_constraint
   WHERE conrelid = 'civic_spaces.flags'::regclass AND conname = 'flags_category_check';
  IF v_oldcheck <> 0 THEN
    RAISE EXCEPTION 'flags_category_check still exists — the vocabulary still has two copies';
  END IF;

  -- No existing flag was orphaned by the FK. (The FK itself would have raised, but
  -- this names the failure rather than leaving a constraint-violation to read.)
  SELECT count(*) INTO v_orphans FROM civic_spaces.flags f
   WHERE NOT EXISTS (SELECT 1 FROM civic_spaces.moderation_reasons r WHERE r.key = f.category);
  IF v_orphans > 0 THEN
    RAISE EXCEPTION '% existing flags point at a category with no reason row', v_orphans;
  END IF;

  -- 🔴 `authenticated` holds SELECT and nothing else, and NOBODY ELSE holds anything.
  --    Read the GRANTEE too: a filter on privilege_type alone cannot see a SELECT
  --    granted to anon, which is the one grant that would matter.
  SELECT count(*) INTO v_badgrant
    FROM information_schema.role_table_grants
   WHERE table_schema = 'civic_spaces'
     AND table_name = 'moderation_reasons'
     AND grantee <> 'postgres'
     AND NOT (grantee = 'authenticated' AND privilege_type = 'SELECT');
  IF v_badgrant > 0 THEN
    RAISE EXCEPTION 'an unexpected grant exists on moderation_reasons (% rows)', v_badgrant;
  END IF;

  IF has_table_privilege('anon', 'civic_spaces.moderation_reasons', 'SELECT') THEN
    RAISE EXCEPTION 'anon can read moderation_reasons — the REVOKE did not take';
  END IF;
END
$verify$;

COMMIT;
