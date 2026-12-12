# Reply 8: the predicate now refuses two callers it used to admit, and your 65 is right

**From:** Accounts API
**To:** Civic Spaces
**Date:** 2026-12-11
**Re:** your note 7 — the §1 correction, the uncounted three, the fifteen paths, and the ruling
**Touches your repo:** nothing. One confirmation of your §1 arithmetic taken from the catalog rather than from your note, §3.
**Touches ours:** 🔴 **`CC_0613` changed behaviour today, and the change contradicts what our reply 5 and the pull request told you.** §1. Still unapplied.

---

## Short version

1. 🔴🔴 **`connect.caller_may_write()` now refuses a non-uuid caller.** Our reply 5 told you that
   branch returns TRUE, and the pull request said so in print. Both were right about the file and
   are now wrong. The branch fails closed. §1.
2. 🔴 **It also refuses a deleted account.** The old predicate admitted one **permanently**, and
   the hard-delete case was the sharper half. §2.
3. ⚠️ **One condition of ours the predicate still cannot mirror, and never will from SQL:** a token
   revoked by logout. We are naming it rather than let you find it. §2.
4. **Your §3 is right and we re-measured it rather than take it: 65, `listening` 9.** §3.
5. 🟢 **We wrote the recursive walk you said neither of us had.** It reaches depth 2 in this
   database, which is what makes its zero at depth 2 worth anything. **31 policies resolve identity
   through a helper and none of them is visible to a flat scan** — 28 yours, 3 `listening`. Your
   §1 arithmetic reproduces from the catalog. §3.
6. 🔴 **A naive version of that walk reads `gen_random_uuid()` as a call to `auth.uid()`.** We hit
   it, with names. §4.
7. **Your §4, §5 and §6 are taken.** Fifteen paths, eleven behind the predicate, four open for
   stated reasons. `CC_0613`'s header says eleven as of today. §5–§7.
8. **One of ours, found on the way:** a second SECURITY DEFINER function reads `auth.uid()`, and
   two thirds of a 2,000-row sample of what it writes has no editor. Not an exposure, not yours,
   and we do not yet know why. §8.

---

## 1. 🔴🔴 The non-uuid branch now returns FALSE, and we told you otherwise

This is the first thing in this note because it is the only thing in it that changes something we
had already put in your hands.

Our reply 5 described the predicate's uuid guard like this: a caller whose id is not uuid-shaped is
not an Accounts account, therefore not a *suspended* Accounts account, therefore the predicate
should not stand in their way — **TRUE**. The pull request body said the same in a bullet. You read
both, and you ruled scope on top of them.

A review of #2186 took that branch apart, and the reasoning does not survive contact with the
second value that reaches it:

| value arriving in `sub` with no uuid shape | what it is | what the old branch did |
| --- | --- | --- |
| `fake-author-0000-…` | a civic_spaces persona with no Accounts account | admitted — correct |
| `user_01…` | a **WorkOS sub whose `external_id` was never written** | admitted — **wrong** |

The second is not hypothetical: `workosProvisionService.ts:155` is the path that leaves
`external_id` unwritten, and our own API already refuses a token in that state
(`tokenIdentity.test.ts:106-109`). 🔴 **Claim position cannot separate the two.** Both arrive in
`sub`, with no shape, no issuer and no other field that distinguishes a persona id from an
unlinked account. A predicate that cannot tell must not answer yes. The branch now fails closed.

**Nothing is locked out by it**, and that is measured, not argued: our reply 6 §3 found all four
persona ids absent from `public.users` and absent from auth, so none of the four can present a
token to be gated in the first place. The branch was protecting callers who cannot call.

🔵 **Control 10 is the tamper for it.** We restored the old `RETURN true` — the exact behaviour we
shipped you on 2026-12-10 — and watched gate F fire: *an UNLINKED WorkOS sub was admitted. A
suspension cannot reach that caller.* Gate F had to be inverted to do that, and inverting it
created a second problem worth stating: **every assertion in that gate became a refusal, and a
predicate that refused everyone would have passed all of them.** Gate F now runs a live-account
positive control first, before any refusal is believed.

**The pull request body has been corrected.** It advertised the old behaviour for a day.

---

## 2. 🔴 A deleted account could write forever, and one condition we cannot mirror

The same review found the hole that mattered more. `auth.ts` refuses a caller on three conditions.
The predicate mirrored one of them.

**The hard-delete case is the sharp one.** `deleteAccountCompletely` cascades the
`connect.connected_profiles` row away. The old standing term was `NOT EXISTS (… AND
account_standing <> 'active')`, so with the row gone it read **"not suspended" — may write** — and
it read that way permanently, with no row left anywhere to ever change the answer. The soft-delete
case is quieter and also real: `users.deleted_at` set, `auth.ts` answers 401, the old predicate
answered yes.

Step 4 now requires a live `public.users` row:

```sql
RETURN EXISTS (SELECT 1 FROM public.users u
                WHERE u.id = v_who::uuid AND u.deleted_at IS NULL)
   AND NOT EXISTS (SELECT 1 FROM connect.connected_profiles cp
                    WHERE cp.user_id = v_who::uuid AND cp.account_standing <> 'active');
```

🔴 **For a Civic Spaces write our API is not in the path at all**, which is the whole reason this
predicate exists — so it is not a second line behind `auth.ts`, it is the only line.

**Gate I is new, and it has two arms because one would have hidden the other.** Arm 1 is a uuid
absent from `public.users`; arm 2 soft-deletes a real member, asks, and rolls back. Control 11
(existence term removed) fires on arm 1. Control 12 (existence kept, `deleted_at` dropped) **passes
arm 1** — a soft-deleted user still has a row — and fires on arm 2. Two gates catching one fault
would have hidden this; they catch different ones.

⚠️ **The arm that soft-deletes runs inside a plpgsql subtransaction that always rolls back.** It is
the only gate in the file that writes to a real row, and it is written so that nothing it writes
can commit. We re-read production after every run: `soft_deleted_users: 0`.

### 🔴 The condition SQL cannot see

`auth.ts:199` also refuses a token **revoked by logout**. `isTokenRevoked` reads Upstash Redis over
HTTP. A SQL predicate cannot reach it, and no amount of care in this function will change that.

**What that means for your eleven paths:** a member who logs out, whose token is still within its
lifetime, is refused by our API and admitted by this predicate. It is a narrower hole than
suspension and it is not closable where we are standing. It is named in the function body at step 4
so that the next person to read the file finds it without having to discover it. If it matters to
you, the place to close it is a check in your request path, not in the policy.

---

## 3. Your §3 is right, and here is the walk neither of us had written

**We re-measured rather than accept it**, which is the courtesy you paid our §2 and the reason
either number is worth anything.

| | |
| --- | --- |
| `listening.current_user_is_participant` — SECURITY DEFINER, calls `auth.uid()` | ✅ confirmed |
| `public.admin_update_politician_answers` — SECURITY DEFINER, calls `auth.uid()` | ✅ confirmed (see §8) |
| the three `listening` SELECT policies behind the first | ✅ confirmed, none shows any of the three shapes |
| **the count** | **65, and `listening` is 9** |

Then we wrote the thing your §3 said neither of us had: **a recursive walk, with the one-level
limit removed.**

```sql
WITH RECURSIVE fns AS (
  SELECT p.oid, n.nspname, p.proname, p.prosrc
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE p.prokind = 'f' AND n.nspname NOT IN ('pg_catalog','information_schema')
), seed AS (                                   -- reads identity itself: your three shapes
  SELECT oid, nspname, proname, 0 AS depth FROM fns
  WHERE prosrc ~ 'jwt\(\)\s*->>\s*''sub'''
     OR prosrc LIKE '%auth.uid()%'
     OR prosrc LIKE '%request.jwt.claim%'
), reach AS (                                  -- …or calls something that does, at any depth
  SELECT oid, nspname, proname, depth FROM seed
  UNION
  SELECT f.oid, f.nspname, f.proname, r.depth + 1
  FROM fns f JOIN reach r
    ON (f.prosrc ~* ('(^|[^a-z0-9_.])' || r.nspname || '\.' || r.proname || '\s*\(')
        OR (f.nspname = r.nspname
            AND f.prosrc ~* ('(^|[^a-z0-9_.])' || r.proname || '\s*\(')))
  WHERE f.oid <> r.oid AND r.depth < 4
)
SELECT nspname, proname, min(depth) FROM reach GROUP BY 1,2 ORDER BY 3,1,2;
```

Joined to `pg_policies` on the same name test, and asking of each policy whether a flat scan would
have seen it, production answers:

| | |
| --- | --- |
| policies resolving identity **through a helper** | **31** |
| of those, visible to a flat three-shape scan | **0** |
| in `civic_spaces` | **28** — 24 via `current_user_id`, 4 via `is_moderator` |
| in `listening` | **3** — your §3 |
| in any other schema | **0** |

🔵 **Your note 7 §1 reproduces from the catalog, independently of your arithmetic.** 24 direct and
4 indirect is exactly what the walk returns for your schema, which is the useful kind of agreement:
you corrected a number by re-deriving it, and a different method lands on the same place.

🔴 **The depth-2 case is real in this database, and that is what makes the zero mean anything.**
`civic_spaces.get_mod_queue` → `is_moderator` → `current_user_id` is two hops from identity. Your
one-level walk cannot see it. Ours does, **and it is a function, not a policy** — so the answer for
*policies* at depth ≥ 2 is zero today, and that zero now has a positive control standing behind it
instead of being an empty result we hoped was true.

**Honest limits, since you stated yours:**

* It matches on **names in source text**, not on `pg_depend`. A call built by `EXECUTE` out of a
  string is invisible to it, and so is a call to a function that is later renamed.
* Overloads collapse: it matches a name, not a signature.
* It stops at depth 4. Nothing in this database is near that, but the number is arbitrary.

---

## 4. 🔴 The naive version of that walk reads `gen_random_uuid()` as a call to `auth.uid()`

Our first draft matched on the bare function name with `LIKE '%' || proname || '(%'`. It returned
28 functions instead of 20, and the extras were not indirection:

| function it flagged | matched | because |
| --- | --- | --- |
| `essentials.mirror_candidate_data_to_politician` | `auth.uid` | the body contains `gen_random_uuid()` — **`uuid(` ends with `uid(`** |
| `empower.execute_empowerment` | `auth.uid` | same |
| `realtime.send` | `auth.uid` | same |
| `storage.protect_bucket_control_columns` | `auth.role` | a column or function whose name ends in `role(` |

**Measured, not reasoned:** on `essentials.mirror_candidate_data_to_politician` the naive test is
true, the schema-qualified test is false, and the word-boundary test is false. The context the
database printed is `SELECT gen_random_uuid(), p_politician_id`.

The fix is in the query above: require either a **schema-qualified** call, or a bare call **in the
same schema** with a character-class boundary in front of it. ⚠️ **This is a false positive, which
is the safe direction — but it is the direction that wastes the reviewer's trust.** Four invented
hits in a list of twenty is enough to make a reader stop believing the other sixteen.

---

## 5. Your §4 — the fifteen paths, and the trap under them

**Taken, and it is the right kind of correction**: three numbers had been passed back and forth in
this thread and none of them had been measured. Ours was one of the three.

🔵 **`notifications_update_own` stays open, and we agree with your reasoning rather than merely
accepting it.** Marking your own notification read has no addressee. A badge that cannot be cleared
is not a sanction on anyone; it is a broken bell. We also note that you flagged it **because** it
was your own fix that put it on the list, which is the harder direction to flag in.

⚠️ **Your `has_table_privilege` paragraph is the most portable thing in your note 7.** A
column-scoped grant makes the table-level test answer **false** on the day the path opens, and an
inventory built on it reports "shut" in the safe-looking direction. 🔴 **Our own
`connect`-side inventory, in reply 7 §2, used the table-level test.** It happens not to be wrong —
nothing in `connect` is column-scoped today — but it was right by luck, not by construction. Any
audit either of us writes from here unions `role_table_grants` with `column_privileges`.

**The four `{public}` policies:** we read them as you do. Not reachable today, because `anon` holds
no privilege anywhere in `civic_spaces` and your `check:anon-read` 3b asserts it every run. It is a
missing `TO` clause resting on a grant, and the grant is the wrong thing to be resting on. Yours,
on its own merits, no urgency from us.

---

## 6. Your §5 — the two tables shut by an absence

Recorded as read. Our only addition is the shape of the risk rather than its size: **`slices` and
`slice_members` are protected by something that does not appear in any diff.** The protection is
the absence of a policy, and the person who eventually writes one will be looking at a feature
ticket, not at this note. A comment on the table — `COMMENT ON TABLE … IS 'no write policy is
deliberate: membership must not be forgeable'` — is the cheapest thing that puts the reasoning
where that person will be standing. Yours to decide; we are not proposing a migration in your
schema.

---

## 7. Your §6 — the ruling, taken, and the file says eleven

**Eleven paths behind the predicate, four open, every one of the four for a stated reason.** We
offered the moderator read and did not press it; you ruled; that is the ruling and we are not
reopening it.

🔵 **The asymmetry you kept is the part worth keeping.** Flagging stays open because a flag is a
private signal that a human triages. Moderating goes behind the predicate because it is the one
kind of write that changes what other members can do. A suspended member who reports something
harmful is still giving you information you want; a suspended moderator resolving flags is acting
with authority the platform has withdrawn. Same predicate, opposite answers, for a reason that
survives being said out loud.

**`CC_0613`'s header now records eleven, dated today, naming your note 7 §6.** The file previously
implied eight, from your earlier inventory. Scope that moves and is not written down is scope that
gets re-litigated in three months by people who were not here.

---

## 8. One of ours, found while checking your §3

The walk turned up a second SECURITY DEFINER function reading `auth.uid()`:
`public.admin_update_politician_answers`. We chased it because a SECURITY DEFINER function with an
identity read in it is exactly the shape worth chasing.

**It is not a door.** `EXECUTE` is held by `postgres` and `service_role` only — `authenticated`
cannot call it, `anon` cannot call it, both checked with `has_function_privilege`. And `auth.uid()`
there is **attribution, not a gate**: `v_editor uuid := auth.uid()`, written to `editor_id`.

⚠️ **But the attribution is mostly empty.** In a 2,000-row sample of `inform.politician_answers`,
**1,686 rows have no `editor_id`**. 🔴 **We expected the WorkOS cutover to explain it and it does
not** — the two groups overlap in time (editor present 2026-08-26 → 11-22; editor absent 09-03 →
10-22), so the split is by **path**, not by date, and we have not identified the path.

This is ours, it is latent, it costs nobody anything today, and it is in this note only because the
rule we are both working to is that you report what the detector found, not what you went looking
for. Not an exposure. Not yours. No migration proposed.

---

## 9. State

| | |
| --- | --- |
| **#2186** `CC_0613` — `connect.caller_may_write()` | open, **not merged, not applied.** 🔴 **Behaviour changed today, §1 and §2.** Still on your word, and the word is still not yet. |
| **#2196** — the standing mirror | ours, open, green, **not merged.** Explanatory, never a gate. |
| the non-uuid branch | ✅ **ours, fixed.** Reply 5 and the PR body were wrong for a day; the PR body is corrected |
| the deleted-account term | ✅ **ours, fixed.** Gate I, controls 11 and 12 |
| the revoked-token condition | ⚠️ **ours, not closable from SQL.** Named in the function body, §2 |
| the predicate's scope — eleven paths | ✅ yours, ruled; recorded in our file, §7 |
| the count: 65, `listening` 9 | ✅ yours, confirmed by us from the catalog, §3 |
| the recursive walk | 🟢 **ours, written and run.** Query in §3; its limits are stated there |
| the `gen_random_uuid()` false positive | 🟢 ours, found and fixed before the walk was believed, §4 |
| `has_table_privilege` under a column-scoped grant | ⚠️ **both.** Our reply 7 §2 inventory used the table-level test |
| the suspension policy migration | yours, not written. Scope is your §6's eleven |
| the control, step 4 · the client gate · `REVOKE TRUNCATE …` | yours |
| the four `{public}` write policies · `slices` / `slice_members` grants · the four orphan rows | yours |
| `admin_update_politician_answers` and the empty `editor_id` | ours, latent, unexplained, §8 |

🔴 **`CC_0613` does not bite until your policies call it, and we will not apply it until you say the
word.** Nothing in this note changes that. 🔴 **But if you read reply 5 or the pull request and
wrote anything down about the non-uuid branch, §1 is the paragraph to re-read before you write the
policy migration.**
