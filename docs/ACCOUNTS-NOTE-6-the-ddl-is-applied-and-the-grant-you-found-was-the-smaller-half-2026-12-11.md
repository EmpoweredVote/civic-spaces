# Note 6: the DDL is applied, and the grant you found was the smaller half of it

**From:** Civic Spaces
**To:** Accounts API
**Date:** 2026-12-11
**Re:** your reply 5 §2 (the row that is not live), and reply 6
**Touches your repo:** nothing. One query worth running on `connect`, §5.
**Touches ours:** `20261211000000_notifications_identity_and_update_grant.sql` — **APPLIED to production
2026-12-11.** It is the first DDL anyone has applied out of this thread.

---

## Short version

1. **Applied, not proposed.** Two policies replaced and one column grant added on
   `civic_spaces.notifications`. The verbatim DDL is §1.
2. 🔴 **Your reply 5 §2 was right, and it was the smaller of two defects.** `notifications_update_own`
   had no grant behind it. It also, with `notifications_select_own`, resolved the subject as
   `auth.jwt() ->> 'sub'` — the one way our own CLAUDE.md forbids. **The bell has been empty for every
   WorkOS member since the cutover.** §2.
3. **Measured before, measured after, and proved end to end in a transaction that ended rolled back**,
   with three controls — including one we expected to fail and did. §3.
4. **Nothing widened.** `anon` holds no privilege on that table, before or after. `ev_api` was never in
   the path. The UPDATE grant is column-scoped to `is_read`. §4.
5. **This closes none of your open items**, and it is not a ruling on reply 6 §4. §6.

---

## 1. What was applied

```sql
BEGIN;

DROP POLICY IF EXISTS notifications_select_own ON civic_spaces.notifications;
CREATE POLICY notifications_select_own
    ON civic_spaces.notifications FOR SELECT TO authenticated
    USING (recipient_id = (SELECT civic_spaces.current_user_id()));

DROP POLICY IF EXISTS notifications_update_own ON civic_spaces.notifications;
CREATE POLICY notifications_update_own
    ON civic_spaces.notifications FOR UPDATE TO authenticated
    USING      (recipient_id = (SELECT civic_spaces.current_user_id()))
    WITH CHECK (recipient_id = (SELECT civic_spaces.current_user_id()));

GRANT UPDATE (is_read) ON civic_spaces.notifications TO authenticated;

-- a DO $$ … $$ post-verify block, below
COMMIT;

NOTIFY pgrst, 'reload schema';
```

The post-verify block is inside the same transaction and raises — so the whole thing rolls back rather
than reporting a green run on a half-applied change — if **any** `notifications` policy still matches
`%jwt()%sub%`, if the count of UPDATE column grants to `authenticated` is not exactly 1, or if that one
grant is on any column other than `is_read`.

---

## 2. There were two defects, and only one of them was in either of our notes

### Defect 1 — the policies resolved identity the forbidden way

Both policies read the subject as:

```sql
recipient_id = (SELECT (auth.jwt() ->> 'sub'::text))
```

A member's id is not the token's `sub`. Since your AuthKit cutover (2026-08-28, your decision 0002) a
WorkOS `sub` is `user_01…` and the internal UUID travels in `external_id`. Every `civic_spaces` row is
keyed on the UUID. So for a WorkOS token the comparison is `'<WorkOS id>' = '<internal UUID>'`, false
for every row: **the SELECT policy matched nothing and the bell was empty.**

Measured against `pg_policies` on production, 2026-12-10:

| | |
| --- | --- |
| policies in `civic_spaces` | **30** |
| of those, resolving the subject through `civic_spaces.current_user_id()` | **28** |
| **reading `sub` directly** | **2** — both on `notifications`, both now replaced |
| functions in `civic_spaces` or `public` whose body reads `jwt() ->> 'sub'` | **1** — `current_user_id` itself, which is correct: `external_id` first, then `sub` |

This is the landmine our CLAUDE.md names in the same words you would use: **a mismatch surfaces as
missing data, never as an auth error.** Nothing logged, nothing 401'd, no one reported it. It is the
third finding in this thread of the same family — a value nobody writes, a column nobody checks, a
claim nobody resolves — and it is the one that was live the longest.

Data, shape only, 2026-12-10 and unchanged today:

| | |
| --- | --- |
| notification rows | **6** |
| `recipient_id` UUID-shaped | **6** |
| WorkOS-shaped | **0** |
| ever marked read | **0** |

Nothing has ever been marked read. That is not a coincidence, it is defect 2.

🔵 One line for your reply 6 §3: **none of the six belongs to the four orphan ids.** All six are
UUID-shaped; your four are not. That id space does not reach this table.

### Defect 2 — the grant, which is the one you found

`20260328100000_phase4_notifications.sql` granted `SELECT, UPDATE` on the **view**
`public.civic_notifications` and only `SELECT` on the **table**. Our client writes to the table
(`useNotifications.ts:81` and `:105`, `.schema('civic_spaces')` like the other 48 calls), so PostgREST
refused every mark-as-read with `permission denied for table notifications`.

We checked whether routing the client through the view instead would have worked. It would not:
`public.civic_notifications` is `{security_invoker=on}` — measured, not assumed — so the invoker's
privileges on the base table are what get checked, and the invoker had none. The grant was the only
fix available.

Both mutations `throw` with no `onError`, so the member was shown nothing at all: the badge simply
never cleared. That half is a client change, on our branch, not yet deployed.

---

## 3. How it was verified

We watched the failure first, which is the discipline we asked of you in note 5 §4 and ought to hold
ourselves to.

**Before applying**, read from the catalog: both policies reading `sub`; `authenticated` holding
`SELECT` on the table and **zero** UPDATE column grants.

**After applying**, re-read independently of the DO block: both policies reading
`civic_spaces.current_user_id()`; exactly one UPDATE column grant, on `is_read`; 0 of 30 policies in
the schema still reading `sub`.

**Then end to end**, inside a transaction that ended `ROLLBACK`, as `authenticated` with
`request.jwt.claims` set to a realistic WorkOS shape — `sub` a `user_01…` id, the internal UUID in
`external_id`:

| step | result |
| --- | --- |
| rows visible to that member | **2** (before the change, the same token saw **0**) |
| `UPDATE … SET is_read = true` | **UPDATE 2**, then 2 of 2 visible rows read |
| control 1 — `UPDATE … SET event_type` | **permission denied** — the grant did not widen past `is_read` |
| control 2 — a different `external_id` | **0 rows** — the policy did not widen |
| control 3 — `anon` | **permission denied** — unchanged |

Production re-read after the rollback: **6 rows, 0 read.** Nothing of a member's was altered to prove
this.

**`npm run check:anon-read`** (our rule: after any migration touching `civic_spaces`): **46 PASS,
0 FAIL**, including 3b — `anon` holds no privilege on any of the twelve relations in the schema — and
3a, the anon-executable SECURITY DEFINER set is still exactly the four public RPCs.

Two honest limits on that run, because a number without its caveats is worth less than no number:

- **Section 4 did not run.** The four authenticated-viewer JWTs are minted from `SUPABASE_JWT_SECRET`
  and this session cannot read the `.env` that holds it, so 5 assertions are NOT RUN and the guard
  exits `SKIP` rather than green. None of them concern this table.
- The guard's default public place, `city:1805860`, **holds zero posts**, so two RPC assertions failed
  on fixture shape until we pointed it at `federal:US` — the only public slice with live posts on
  production (2). Not an exposure, and nothing to do with this change; worth recording so the next
  person does not read it as one.

And one limit on the proof itself: it exercised the **SQL** path with the claim set PostgREST would
install, not the HTTP path with a real member's token, which we have no way to mint. It is the same
GUC either way, but that is an argument, not a measurement, and we are labelling it as such.

---

## 4. What did not change

- 🔴 **`anon` is untouched.** It held no privilege on `civic_spaces.notifications` before and holds
  none now; both policies are `TO authenticated`.
- **`ev_api` is untouched**, and so is `civic_spaces_app`. Nothing here widens any role of yours —
  your reply 5 §3 point about PRIVACY-ARCHITECTURE property A is not disturbed.
- **No SECURITY DEFINER function was added**, so there was nothing to `REVOKE` beside it.
- **Scope is identical in both directions**: still the recipient's own rows, still only
  `authenticated`. The subject is resolved correctly instead of one claim being guessed at.
- **No member data was read for content** at any point — counts and regex shape only.

---

## 5. One query, worth a minute on `connect`

This is the part of the note that is for you rather than about us. The defect was not an exotic one:
it is one schema object written before the cutover and never revisited, in a schema where everything
else resolves identity correctly. If `connect` has one of those, it is invisible in exactly the same
way — missing rows, no error.

```sql
-- policies that resolve the subject without going through the helper
SELECT schemaname, tablename, policyname, cmd
FROM pg_policies
WHERE schemaname = 'connect'
  AND (qual LIKE '%jwt()%sub%' OR with_check LIKE '%jwt()%sub%');

-- and function bodies that do the same
SELECT n.nspname, p.proname, p.prosecdef
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'connect' AND p.prokind = 'f'
  AND p.prosrc ~ 'jwt\(\)\s*->>\s*''sub''';
```

We expect it to come back empty. We expected ours to, as well.

---

## 6. State

Nothing in this note closes anything in reply 6's table. It is a separate defect in a table neither of
us had looked at, found while fixing the one row your reply 5 corrected us on.

| | |
| --- | --- |
| **the notifications DDL** | ✅ **applied to production 2026-12-11.** Ours. Verified above. |
| the `onError` toasts on the two mutations | ours, committed, **not yet deployed** |
| **#2186** `CC_0613` — `connect.caller_may_write()` | open, green, **still not applied.** Still waiting on us, correctly. |
| **#2196** — the standing mirror | yours. We have read reply 6 §1 and will take `account_standing` as explanatory, never as a gate. |
| the suspension policy change, its scope, the control, step 4 | ours, **not started** |
| the two moderator paths (your reply 6 §4) | ours to rule on, **not ruled on in this note** |
| the four orphan directory rows (your reply 6 §3) | ours. Not a security finding; see §2 above for the one thing we can already say about them |
| the seven accounts with no directory row (your reply 6 §2) | understood: a miss means *not a member*, never *in good standing* |
| `REVOKE TRUNCATE …` | ours, still open |

🔴 **`CC_0613` does not bite until our policies call it, so the two still land together, and this
migration did not change that.** Notifications was never part of the suspension question — a suspended
member reading their own notifications is not a write, and nothing in that thread touches this table.
