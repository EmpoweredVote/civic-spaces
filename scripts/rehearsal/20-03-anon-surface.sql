-- The anon surface of civic_spaces, read inside the rolled-back transaction.
-- All ten of 20-02 and 20-03 are applied (2026-12-31), so check:anon-read can
-- see these functions too; this arm stays because it needs no .env.local, no
-- psql grants beyond the one URL, and it runs in the same breath as the arms
-- that create the scratch rows.
--
-- 🔴 A new SECURITY DEFINER is anon-callable the moment it is created (Postgres
--    grants EXECUTE to PUBLIC by default and anon resolves this schema since
--    2026-11-02). The expected answer is EXACTLY FOUR, and they are named.

SELECT
  count(*)                                                                      AS definers,
  count(*) FILTER (WHERE has_function_privilege('anon', p.oid, 'EXECUTE'))      AS anon_executable
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'civic_spaces' AND p.prosecdef;

SELECT string_agg(p.proname, ', ' ORDER BY p.proname) AS anon_executable_names
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'civic_spaces'
  AND p.prosecdef
  AND has_function_privilege('anon', p.oid, 'EXECUTE');

-- And no table in this schema became readable.
SELECT count(*) AS anon_readable_tables
FROM information_schema.tables t
WHERE t.table_schema = 'civic_spaces'
  AND has_table_privilege('anon', format('civic_spaces.%I', t.table_name), 'SELECT');
