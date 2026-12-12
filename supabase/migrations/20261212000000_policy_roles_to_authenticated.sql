-- Six policies in civic_spaces apply to every role. They should apply to `authenticated`.
--
-- ---------------------------------------------------------------------------
-- WHAT IS WRONG
-- ---------------------------------------------------------------------------
-- A policy written without a `TO` clause defaults to PUBLIC, which in Postgres means every
-- role — present and future, `anon` included. Measured against pg_policies on production,
-- 2026-12-12:
--
--     roles             count
--     {authenticated}      24
--     {public}              6
--
-- Thirty policies in the schema; twenty-four name their audience and six inherit it. All six
-- of the six are on two tables:
--
--     follows      follows_select_own          SELECT
--     follows      follows_insert_empowered    INSERT
--     follows      follows_delete_own          DELETE
--     friendships  friendships_select_own      SELECT
--     friendships  friendships_update_accept   UPDATE
--     friendships  friendships_delete_own      DELETE
--
-- ---------------------------------------------------------------------------
-- WHERE IT CAME FROM — and why one of the seven escaped
-- ---------------------------------------------------------------------------
-- `20260328000000_phase3_social_graph.sql` created all seven policies on these two tables and
-- wrote `TO` on none of them. `20260328200000_phase5_moderation.sql` then dropped and recreated
-- `friendships_insert_own` to add a block check, and that recreation DID write `TO authenticated`.
--
-- So the one policy that carries the clause carries it as a side effect of being rewritten for an
-- unrelated reason. The omission was never found and fixed; it was overwritten in one case out of
-- seven, which is why `friendships` today holds three `{public}` policies beside one
-- `{authenticated}` one. Every policy written in the schema since names its audience.
--
-- ---------------------------------------------------------------------------
-- WHY IT MATTERS, STATED HONESTLY — IT IS NOT URGENT AND IT IS NOT COSMETIC
-- ---------------------------------------------------------------------------
-- The ev-accounts team raised this (reply 9 §5) as a live hazard: a `{public}` policy that calls
-- `connect.caller_may_write()` — their suspension predicate, which only `authenticated` may
-- EXECUTE — hands a caller `42501 permission denied for function caller_may_write` instead of a
-- clean refusal, surfacing their function's name in our product.
--
-- 🔴 That cannot reach a caller in this database today, and the measurement is worth recording
-- because it is the reason this file is separate from the suspension migration rather than
-- blocking on it. Measured on production 2026-12-12, in a transaction ended with ROLLBACK:
--
--     anon privileges on follows      SELECT ✗  INSERT ✗  UPDATE ✗  DELETE ✗
--     anon privileges on friendships  the same — nothing
--     DELETE FROM civic_spaces.follows WHERE false, as anon
--         -> ERROR: permission denied for table follows
--     the same as authenticated, with no claims set
--         -> succeeds, 0 rows; the policy WAS evaluated and matched nothing
--
-- The table ACL fires before the policy is planned, so for a role with no grant on the table the
-- policy's function is never called. For the 42501 to reach anyone, a role must hold a write
-- grant on the table AND lack BYPASSRLS AND lack EXECUTE on the function. Read from the catalog
-- with aclexplode(pg_class.relacl) and pg_attribute.attacl — not information_schema, whose
-- role_table_grants only shows grants whose grantor or grantee is a currently enabled role, and
-- "there is no fourth role" is exactly the claim that view can make falsely:
--
--     authenticated   write grants, no BYPASSRLS, holds EXECUTE on the predicate by design
--     postgres        write grants, BYPASSRLS — policies never evaluated
--     service_role    write grants, BYPASSRLS — policies never evaluated
--
-- No fourth role, and no grant to PUBLIC itself on any civic_spaces table. So `{public}` and
-- `TO authenticated` are behaviourally identical on these six right now.
--
-- 🔴 The reason to do it anyway is not the error message. It is that the clause states the
-- policy's audience instead of inheriting it, and the single fact making the inheritance harmless
-- — `anon` holds no grant anywhere in `civic_spaces` — is the fact Phase 18's public read path is
-- built on and the one most likely to be revisited. The day a grant to `anon` is considered, six
-- policies that already name their audience are six fewer things to re-reason about.
--
-- ORDERING: this lands before, or in, the migration that puts the first write path behind
-- `connect.caller_may_write()`. Not after. That is the one constraint ev-accounts asked for and
-- it is accepted; it costs nothing to honour and the cost of getting it wrong is an error message
-- naming another team's function in our product.
--
-- ---------------------------------------------------------------------------
-- WHY `ALTER POLICY` AND NOT DROP/CREATE
-- ---------------------------------------------------------------------------
-- `ALTER POLICY … TO authenticated` changes the role list and leaves USING and WITH CHECK exactly
-- as they are. A DROP/CREATE pair would require restating six predicates — two of which are
-- non-trivial (`follows_insert_empowered` reads connected_profiles; `friendships_update_accept`
-- has distinct USING and WITH CHECK arms) — which is transcription risk for no gain, and would
-- leave a window inside the transaction in which a live table has no policy for that command.
--
-- Scope does not change in either direction. Every one of the six already resolves its subject
-- through `civic_spaces.current_user_id()`, and `authenticated` is the only role that was ever
-- evaluated against them.
--
-- No PostgREST schema reload is needed: nothing PostgREST caches changes here. A policy's role
-- list is read by Postgres when the policy is evaluated, not by PostgREST when it builds a plan,
-- and no grant is touched.
--
-- ---------------------------------------------------------------------------
-- NOT YET APPLIED — but run end to end against production twice, ending in ROLLBACK.
-- ---------------------------------------------------------------------------
-- 2026-12-12, trial 1: the whole file with COMMIT replaced by ROLLBACK.
--     BEGIN / SELECT 7 / six × ALTER POLICY / NOTICE: OK: 0 PUBLIC policies in civic_spaces,
--     six now {authenticated}, 7/30 policies intact, predicates unchanged, anon holds nothing
--     / DO / ROLLBACK
--     Production re-read afterwards: 24 {authenticated}, 6 {public} — unaltered.
--
-- 2026-12-12, trial 2 — a sabotage run, because an assertion that has only ever passed is not
-- evidence. `follows_delete_own` was altered with `TO authenticated USING (true)` instead of the
-- role list alone, which is the exact mistake check 3 exists to catch:
--     ERROR: ALTER POLICY changed 1 policy predicate(s) or the policy set itself
--     Production re-read afterwards: unaltered, follows_delete_own still {public} with its qual.
-- Check 3 compares against the pre-change capture in `_policy_before`, so it fails on any
-- predicate edit, not only on the one that was tried.
--
-- Apply with:
--     psql "$(cat ~/.cs-db-url)" -v ON_ERROR_STOP=1 -X -f <this file>
-- The DO block at the end fails the transaction if anything is off, so a partial apply is not a
-- reachable state. Run `npm run check:anon-read` afterwards — it is a live-exposure test, and a
-- change to a SELECT policy's audience is exactly what it exists to notice.

BEGIN;

-- Capture the predicates before touching anything, so the verify block can prove ALTER POLICY
-- left them alone rather than assert that it ought to have.
CREATE TEMP TABLE _policy_before ON COMMIT DROP AS
SELECT policyname, tablename, cmd, permissive, qual, with_check
FROM pg_policies
WHERE schemaname = 'civic_spaces'
  AND tablename IN ('follows', 'friendships');

ALTER POLICY follows_select_own        ON civic_spaces.follows     TO authenticated;
ALTER POLICY follows_insert_empowered  ON civic_spaces.follows     TO authenticated;
ALTER POLICY follows_delete_own        ON civic_spaces.follows     TO authenticated;

ALTER POLICY friendships_select_own    ON civic_spaces.friendships TO authenticated;
ALTER POLICY friendships_update_accept ON civic_spaces.friendships TO authenticated;
ALTER POLICY friendships_delete_own    ON civic_spaces.friendships TO authenticated;

DO $$
DECLARE
    v_public_left   int;
    v_not_auth      int;
    v_changed       int;
    v_count_two     int;
    v_count_schema  int;
    v_anon_priv     int;
BEGIN
    -- 1. No policy anywhere in the schema applies to PUBLIC any more.
    SELECT count(*) INTO v_public_left
    FROM pg_policies
    WHERE schemaname = 'civic_spaces' AND 'public' = ANY (roles);

    IF v_public_left <> 0 THEN
        RAISE EXCEPTION
            'civic_spaces still has % policy(ies) applying to PUBLIC', v_public_left;
    END IF;

    -- 2. The six are exactly {authenticated} — not merely "not public".
    SELECT count(*) INTO v_not_auth
    FROM pg_policies
    WHERE schemaname = 'civic_spaces'
      AND policyname IN ('follows_select_own', 'follows_insert_empowered', 'follows_delete_own',
                         'friendships_select_own', 'friendships_update_accept',
                         'friendships_delete_own')
      AND roles <> ARRAY['authenticated']::name[];

    IF v_not_auth <> 0 THEN
        RAISE EXCEPTION
            '% of the six policies are not exactly {authenticated}', v_not_auth;
    END IF;

    -- 3. ALTER POLICY touched no predicate. Compared against the pre-change capture, not
    --    against a transcription of what the predicates were believed to be.
    SELECT count(*) INTO v_changed
    FROM _policy_before b
    FULL JOIN (
        SELECT policyname, tablename, cmd, permissive, qual, with_check
        FROM pg_policies
        WHERE schemaname = 'civic_spaces' AND tablename IN ('follows', 'friendships')
    ) a USING (policyname)
    WHERE b.policyname IS NULL
       OR a.policyname IS NULL
       OR a.tablename   IS DISTINCT FROM b.tablename
       OR a.cmd         IS DISTINCT FROM b.cmd
       OR a.permissive  IS DISTINCT FROM b.permissive
       OR a.qual        IS DISTINCT FROM b.qual
       OR a.with_check  IS DISTINCT FROM b.with_check;

    IF v_changed <> 0 THEN
        RAISE EXCEPTION
            'ALTER POLICY changed % policy predicate(s) or the policy set itself', v_changed;
    END IF;

    -- 4. The policy counts are unchanged: seven on the two tables, thirty in the schema.
    SELECT count(*) INTO v_count_two
    FROM pg_policies
    WHERE schemaname = 'civic_spaces' AND tablename IN ('follows', 'friendships');

    SELECT count(*) INTO v_count_schema
    FROM pg_policies WHERE schemaname = 'civic_spaces';

    IF v_count_two <> 7 OR v_count_schema <> 30 THEN
        RAISE EXCEPTION
            'policy count moved: % on follows+friendships (expected 7), % in the schema (expected 30)',
            v_count_two, v_count_schema;
    END IF;

    -- 5. The premise of the whole analysis: anon holds nothing on either table. This migration
    --    does not change that, and a run that finds otherwise is reporting something else.
    SELECT count(*) INTO v_anon_priv
    FROM (VALUES ('civic_spaces.follows'), ('civic_spaces.friendships')) t(rel)
    CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) p(priv)
    WHERE has_table_privilege('anon', t.rel, p.priv);

    IF v_anon_priv <> 0 THEN
        RAISE EXCEPTION
            'anon holds % privilege(s) on follows/friendships; it should hold none', v_anon_priv;
    END IF;

    RAISE NOTICE 'OK: 0 PUBLIC policies in civic_spaces, six now {authenticated}, 7/30 policies intact, predicates unchanged, anon holds nothing';
END $$;

COMMIT;
