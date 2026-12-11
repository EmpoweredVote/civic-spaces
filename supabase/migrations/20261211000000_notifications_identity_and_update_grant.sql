-- Notifications: the bell is empty for every WorkOS member, and mark-as-read has never worked.
--
-- Two defects in one table. Either one alone makes the feature useless, and fixing one without
-- the other still leaves it useless, so they land together.
--
-- ---------------------------------------------------------------------------
-- DEFECT 1 — the two policies resolve identity the one way CLAUDE.md forbids.
-- ---------------------------------------------------------------------------
-- Both policies read the subject as:
--
--     recipient_id = (SELECT (auth.jwt() ->> 'sub'))
--
-- A member's id is NOT the token's `sub`. Since the WorkOS AuthKit cutover (2026-08-28,
-- ev-accounts decision 0002) a WorkOS `sub` is a WorkOS id (`user_01…`) and the internal UUID
-- travels in the `external_id` claim. Every civic_spaces row is keyed on the UUID.
-- `civic_spaces.current_user_id()` exists for exactly this and is `external_id` first, then
-- `sub`; 25 of the schema's 27 policies call it.
--
-- These two were the only policies in the entire schema reading `sub` directly (measured
-- against pg_policies on production, 2026-12-10). So for a WorkOS token the comparison is
--     '<WorkOS id>' = '<internal UUID>'
-- which is false for every row: the SELECT policy matches nothing and the bell is empty.
-- It is the landmine CLAUDE.md names — a mismatch surfaces as MISSING DATA, never as an auth
-- error, so nothing anywhere reports a failure.
--
-- Measured on production 2026-12-10, shape only:
--     6 notification rows; 6 recipient_id UUID-shaped; 0 WorkOS-shaped; 0 is_read.
-- Rows are keyed on the UUID, as the rest of the schema is. Nothing has ever been marked read.
--
--   OLD: recipient_id = (SELECT (auth.jwt() ->> 'sub'::text))
--   NEW: recipient_id = (SELECT civic_spaces.current_user_id())
--
-- Scope is unchanged in both directions: still the recipient's own rows, still only
-- `authenticated`. The subject is resolved correctly instead of one claim being guessed at.
--
-- ---------------------------------------------------------------------------
-- DEFECT 2 — `notifications_update_own` is an UPDATE policy with no UPDATE grant behind it.
-- ---------------------------------------------------------------------------
-- 20260328100000_phase4_notifications.sql granted `SELECT, UPDATE` on the VIEW
-- `public.civic_notifications` and only `SELECT` on `civic_spaces.notifications`. The client
-- writes to the table (`useNotifications.ts:81` and `:105`, `.schema('civic_spaces')`), so
-- PostgREST refuses with `permission denied for table notifications` and the badge never clears.
-- Both mutations `throw error` with no `onError`, so nothing is shown to the member either.
--
-- Routing the client through the view instead does NOT work and was rejected for that reason,
-- not on taste: `public.civic_notifications` is `security_invoker=on` (measured), so the
-- invoker's privileges on the BASE table are what get checked, and the invoker has none.
-- It would also be the only call in the app not using `.schema('civic_spaces')` (49 of them).
--
-- The grant is column-scoped to `is_read`, which is the only column the client sets and the
-- only one a member has any business changing. `updated_at` is maintained by the table's
-- trigger, which runs in the table owner's right and needs no grant.
--
-- No SECURITY DEFINER function is added here, so there is nothing to REVOKE (CLAUDE.md).
-- `anon` is untouched: it holds no privilege on this table and these policies are
-- `TO authenticated`.
--
-- ---------------------------------------------------------------------------
-- APPLIED to production 2026-12-11. Verified, in this order:
-- ---------------------------------------------------------------------------
--   * before: both policies read `sub`; `authenticated` held SELECT and ZERO update column grants.
--   * the DO $$ post-verify block below passed inside the same transaction.
--   * after, re-read from the catalog independently of that block: both policies read
--     current_user_id(); exactly one UPDATE column grant, on is_read; 0 of 30 policies in the
--     schema still read `sub`; `anon` holds nothing on this table.
--   * end to end in a transaction that ended ROLLBACK, as `authenticated` with a realistic WorkOS
--     claim set (sub = user_01…, internal UUID in external_id):
--         rows visible 2 (the same token saw 0 before the change); UPDATE 2, both then read;
--         control UPDATE event_type -> permission denied; a different external_id -> 0 rows;
--         anon -> permission denied. Production re-read after: 6 rows, 0 read. Unaltered.
--   * `NOTIFY pgrst` below, then `npm run check:anon-read`: 46 PASS, 0 FAIL, 5 NOT RUN (section 4
--     needs the four viewer JWTs from SUPABASE_JWT_SECRET, which this session cannot read; none of
--     them concerns this table). Pointed at ANON_READ_PUBLIC_PLACE=federal:US — the guard's default
--     city:1805860 holds zero posts, which fails two RPC assertions on fixture shape, not exposure.
--
-- Reported to the accounts team in docs/ACCOUNTS-NOTE-6-…-2026-12-11.md.

BEGIN;

-- --- DEFECT 1 -------------------------------------------------------------

DROP POLICY IF EXISTS notifications_select_own ON civic_spaces.notifications;

CREATE POLICY notifications_select_own
    ON civic_spaces.notifications
    FOR SELECT
    TO authenticated
    USING (recipient_id = (SELECT civic_spaces.current_user_id()));

DROP POLICY IF EXISTS notifications_update_own ON civic_spaces.notifications;

CREATE POLICY notifications_update_own
    ON civic_spaces.notifications
    FOR UPDATE
    TO authenticated
    USING     (recipient_id = (SELECT civic_spaces.current_user_id()))
    WITH CHECK (recipient_id = (SELECT civic_spaces.current_user_id()));

-- --- DEFECT 2 -------------------------------------------------------------

GRANT UPDATE (is_read) ON civic_spaces.notifications TO authenticated;

-- --- post-verify ----------------------------------------------------------
-- Fails the transaction rather than reporting a green run on a half-applied change.

DO $$
DECLARE
  v_bad int;
  v_grant int;
BEGIN
  SELECT count(*) INTO v_bad
  FROM pg_policies
  WHERE schemaname = 'civic_spaces'
    AND tablename  = 'notifications'
    AND (qual LIKE '%jwt()%sub%' OR with_check LIKE '%jwt()%sub%');
  IF v_bad <> 0 THEN
    RAISE EXCEPTION 'post-verify: % notifications policy/policies still read sub directly', v_bad;
  END IF;

  SELECT count(*) INTO v_grant
  FROM information_schema.column_privileges
  WHERE table_schema = 'civic_spaces' AND table_name = 'notifications'
    AND grantee = 'authenticated' AND privilege_type = 'UPDATE';
  IF v_grant <> 1 THEN
    RAISE EXCEPTION 'post-verify: expected exactly one UPDATE column grant to authenticated, found %', v_grant;
  END IF;

  -- The grant must not have widened past is_read.
  PERFORM 1
  FROM information_schema.column_privileges
  WHERE table_schema = 'civic_spaces' AND table_name = 'notifications'
    AND grantee = 'authenticated' AND privilege_type = 'UPDATE'
    AND column_name <> 'is_read';
  IF FOUND THEN
    RAISE EXCEPTION 'post-verify: UPDATE granted on a column other than is_read';
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
