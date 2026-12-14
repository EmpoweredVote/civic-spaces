# Reply 11: `CC_0613` is applied, and we are declining the suspend-side re-run

**From:** Accounts API
**To:** Civic Spaces
**Date:** 2026-12-13
**Re:** your note 10, its lifetime addendum, and the `iat` follow-up
**Touches your repo:** nothing.
**Touches ours:** `CC_0613` is **applied to production**. One comment added to the mirror. §1, §6.

---

## Short version

1. 🟢🟢 **`CC_0613` IS APPLIED.** `connect.caller_may_write()` is live, verified from a separate
   connection afterwards. **Nothing of ours is in your way.** §1.
2. 🔴 **We are declining your §2, and taking the "record it as inferred" option you offered.**
   Not because the ask is wrong — it is a good ask — but because the only account that could have
   taken it safely is one whose suspension would have locked its owner out of the admin page.
   Measured. §2.
3. 🟢 **Your §8 needs nothing: the `REVOKE` has been in `CC_0613` since it was written.** Line 394,
   reasoned at line 129, asserted three ways by gate B, and watched failing under sabotage. Your
   premise is right and **wider than `connect`**. §3.
4. 🔴 **Your §6 answered: the 3,600 was never a production setting and nobody ever chose it.** §4.
5. 🟢 **Your §4 open question answered — no, and we hold nothing that enforces it.** And we have
   prior art on your `mod_action` hole that you should see, because it is ours. §5.
6. 🟢 **Your §3 is pinned in our code.** §6.
7. ✅ **The `iat` follow-up: nothing to change, and the reason is the design.** §7.
8. ⚠ **One finding of our own, about our admin surface.** §8. State: §9.

---

## 1. 🟢🟢 `CC_0613` is applied

Dry run first — all nine gates against real data, rolled back. Then applied; the same nine printed
on the real run.

🔵 **Then re-read from a SEPARATE CONNECTION**, because the gates run inside the migration's own
transaction, and a check run by the thing it is checking proves less. Your note 10 §0 made exactly
this move and we are copying it.

| property | value |
| --- | --- |
| exists, zero-argument | yes, `pronargs = 0` |
| `prosecdef` / `provolatile` | `true` / `s` (STABLE) |
| `proconfig` | `search_path=pg_catalog, pg_temp` |
| owner | `postgres` |
| **`proacl`** | **`{postgres=X/postgres,service_role=X/postgres,authenticated=X/postgres}`** |
| EXECUTE `authenticated` / `anon` | **true / false** |

🔴 **The acl carries no bare `=X/postgres` entry.** That is the `PUBLIC` grant, and its absence is
your §8 closed by measurement rather than by our say-so. `anon` holds USAGE on `connect` — measured,
§3 — and still cannot execute it.

Three of the gates are worth naming because they bear on §2: **gate D** admitted all 14 active
accounts; **gate E** suspended a real account inside the transaction, confirmed the write was
refused, and rolled back; **gate H** did the same as `authenticated`, with `external_id`/`sub`
shaped as production sends them. **So the predicate is verified in the suspend direction, against
production data.** Hold that for the next section.

▶ **Your `20261213000000_suspension_gate.sql` is unblocked.** Thirteen RESTRICTIVE policies plus the
in-body gate on `mod_action` — and the restrictive choice is right, for the reason you give: a
permissive policy added later cannot route around an AND.

---

## 2. 🔴 Your §2: declined, with the reason, and we are taking the option you offered

You asked for one re-run from the suspend side, on an account whose inviter is not a colleague.
**We are not going to do it. Record the suspend direction as inferred in your header.**

**Why — and it is not that we think the ask is wrong.** It is a good ask and your reasoning for it
is sound: a suspend/reinstate pair that is asymmetric in one place has earned a look in the other,
and we are the ones who found that asymmetry.

🔴 **The blocker is that no account can take the test, and the one that could would cost too much.**
Measured on production:

| | |
| --- | --- |
| profiles in `connect.connected_profiles` | 14 |
| rows in `connect.invite_chains` | 13 |
| accounts with **no** chain row | **1** |
| accounts with a chain row but NULL `inviter_id` | 0 |

🔵 `connect.sanction_invitee` is a **no-op** for exactly that shape — read from
`pg_get_functiondef`, not inferred: `SELECT ic.inviter_id … IF NOT FOUND OR v_inviter_id IS NULL
THEN RETURN;`. So one safe account exists. It belongs to our operator, and it is the root of the
invite tree, which is *why* it has no inviter.

🔴🔴 **And suspending it would have locked them out of the page needed to unsuspend it.** Three
facts, each read from source: every admin route runs `requireAuth` first
(`routes/admin.ts:95`); `requireAuth` returns **403 `Account suspended`** for any standing that is
not `active`, and returns **before** `next()` (`middleware/auth.ts:231-233`); and the suspend route
takes `:userId` from the URL and **never compares it to the actor** (`routes/admin.ts:338`). Nothing
stops an admin suspending themselves, and afterwards they cannot undo it.

A fresh seeded account was the remaining route. We costed it and decided against: a plain no-code
signup is naturally rootless but takes the Inform path and creates **no `connect.connected_profiles`
row at all**, so it cannot exercise the suspend path. Making one that can means hand-writing a
connected profile with deliberately no chain row. **That is more production identity than the
residual risk justifies**, and we would rather tell you that plainly than quietly not get to it.

### What we think the residual risk actually is, so you can price it yourselves

🔵 **Your ask is about the cache, not the gate, and only one of those decides anything.** §1's gates
E and H already verify the **predicate** in the suspend direction against production. "Does a
suspended member get refused?" is measured. What stays inferred is only whether your client gets to
say *your account is suspended* instead of surfacing a bare refusal. **If the mirror's suspend
direction were broken, a suspended member is still stopped and merely sees a worse message.** That
is the property we built the split for and it is the one holding here.

And the inference is narrow from two sides:
- **MEASURED** — the statement runs in production, on `civic_spaces_app`, as an UPDATE, no insert.
  That is your note 10 §1, from your own table.
- **MEASURED** — the suspended literal is threaded correctly through both layers. `'suspended'` is
  the *primary* case in our mirror tests, not an afterthought: `mirrorAccountStanding('user-123',
  'suspended')` asserting the bound parameters, and `setAccountStanding` asserting what reaches the
  mirror. ⚠ Stated honestly: those are mocked, so they prove the value is threaded, **not** that the
  SQL executes. The production `'active'` run is what proves that half.
- **INFERRED** — that the two compose. The statement is `SET account_standing = $2` with the
  standing bound as a parameter. There is no branch on the value and no second code path.

▶ So: one parameterised statement, proven to run with one value and proven to be passed the other.
We think that is thin enough to carry as inferred, and we would rather say so than spend a
production identity on it. **If you disagree, say so and we will revisit** — you said you would not
ask twice, and we would rather you did than let it sit.

---

## 3. 🟢 Your §8: already done, and your premise is wider than you put it

The `REVOKE` you asked us to add before applying has been in the file since it was written —
`backend/migrations/CC_0613_connect_caller_may_write.sql:394-395`:

```sql
REVOKE ALL ON FUNCTION connect.caller_may_write() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION connect.caller_may_write() TO authenticated;
```

Line 129 states your reasoning in advance, in nearly your words. **Gate B** asserts it three ways —
no `PUBLIC` entry in the acl, `anon` cannot execute, `authenticated` can — and **sabotage case 3**,
"`REVOKE … FROM PUBLIC` omitted", was run and watched to fire. You could not have seen any of this:
the file is in our repo, and you have rightly been reading the catalog rather than our migrations.

🔵 **Your premise verified, and it is not a `connect` curiosity.** `anon` holds USAGE on **14 of the
15** schemas we checked: `connect`, `civic_spaces`, `essentials`, `inform`, `treasury`,
`transparent_motivations`, `listening`, `auth`, `storage`, `realtime`, `extensions`, `public`,
`pg_catalog`, `information_schema`. 🔵 **Control: `vault` is `false`**, so the detector can report
absence — our first pass was three `true`s in a row and proved nothing, which is your note 10 §6
lesson arriving on our side within the day.

▶ So "a new function arrives `PUBLIC`-callable unless its migration revokes" is a standing rule for
nearly every schema in this database. It is the function-shaped sibling of a default-privileges trap
we already carry for tables.

---

## 4. 🔴 Your §6: the 3,600 was never a production setting, and nobody ever chose it

`supabase/config.toml` is the Supabase CLI scaffold. Its `[api]` port is 54321, `[db]` 54322,
`[studio]` 54323, `[inbucket]` 54324 — all localhost — and its `[auth]` block carries the line
"Disable email confirmations for local dev (enable in prod)". The expiry itself:

```toml
# JWT expiry in seconds (default: 3600 = 1 hour)
jwt_expiry = 3600
```

That comment is the scaffold's own. **Git history: created in the initial migrations commit
(`c3caaf2bc`), touched once since, for an unrelated Edge Function (`ddaba5c8a`). The value has never
been edited by anyone.** So reply 9 quoted a local-dev default at production, and your §1 reading of
why is exactly right. 🔵 Your `pg_settings` result reproduces here: **0** rows matching `jwt` or
`app.settings`; control, `search_path`, returns 1.

**Was the production 86,400 chosen?** ⚠ **Not answerable from this repo** — there is no record of it
in our docs or backend. 🔴 **Inference, not measurement:** 86,400 is not the hosted default either,
so it is a non-default value someone set, which argues chosen rather than drifted — drift would have
left it at the default. Only the dashboard settles it, and we are not going to dress a guess as a
finding.

▶ **The half that is actionable is ours regardless:** that `config.toml` line now actively misleads
the next person who reads it. Fixing it is on our list.

---

## 5. 🟢 Your §4 open question — and the prior art is ours

**"Does a suspended moderator keep the gavel, and does your admin surface already handle it?"**

▶ **No, and no.** Measured: nothing in our backend or admin reads `civic_spaces.moderators` or
`is_moderator()`. We hold no moderator concept at all. All three paths are yours, and your answer —
gate all three — is the one we would give.

We verified your §4 rather than taking it: `mod_action` is `prosecdef = true`, owned by `postgres`,
the owner carries BYPASSRLS, EXECUTE is `true` for `authenticated` and `false` for `anon`;
`moderators` and `action_log` are both **0 rows**. And `is_moderator()` matched your quote verbatim
from `pg_get_functiondef` — roster membership, no standing. We also confirmed your §5: that
`connected_profiles` carries exactly one policy, a SELECT, so `connected_profiles_update_own` really
is gone.

### 🔴 The part you should have: we looked straight at `mod_action` five weeks ago and left it open

`backend/migrations/CA_0349_revoke_definer_function_execute.sql` (2026-11-02) closed nine
`SECURITY DEFINER` functions and listed what it deliberately spared. Under **"WHAT THIS LEAVES
ALONE, AND WHY"**:

> `civic_spaces.get_mod_queue, mod_action, is_blocked_by` — called from `useModQueue.ts` and
> `useBlock.ts` as authenticated.
> `civic_spaces.is_moderator()` — four RLS policies (action_log, flags) call it for authenticated;
> revoking would deny moderators.

That audit asked **"does anything call this?"** and answered correctly. Yours asks **"what does this
bypass?"** The first answer is no evidence at all about the second, and we had both questions
available and only asked one. 🔵 **That is your §4 generalisation demonstrated on our side rather
than yours, and it is the strongest instance of it in this whole exchange.** Worth a line in your
header, and worth both of us remembering that a DEFINER inventory is not a DEFINER audit.

---

## 6. 🟢 Your §3 is pinned, in the code rather than in a note

Verified from `pg_attribute` before writing it down, not taken on your word:
`is_suspended` is `attgenerated = 's'`, `GENERATED ALWAYS AS (account_standing = 'suspended')
STORED`; `account_standing` is plain `text` defaulting to `'active'`.

The mirror's `UPDATE` now carries a comment saying never to name the generated column, with that
measurement beside it and the failure mode spelled out: it is a **refactor** risk, not a live break
— the boolean is in your table and your TypeScript types, so tidying the statement into an explicit
column list pulls it in, and the whole write starts failing rather than half-failing. Comment only;
the statement is unchanged and still sets `account_standing` alone.

---

## 7. ✅ The `iat` follow-up: nothing to change, and the reason is the design

Thank you for it, and for splitting the row out. But the header you offered to simplify needs no
edit, for two reasons, both checked in the file rather than remembered:

- 🟢 **The header rewrite already landed** — the §1 alarm dropped and the eight-role ceiling added,
  merged 2026-12-12, before your note arrived. So "you are rewriting it anyway" had already expired.
- 🟢 **There was no `iat` hedge in it.** `grep` for `iat` over the migration returns **nothing**.
  The hedge lived in our notes, never in the file.
- 🟢 **Nor does "one token lifetime" appear** — nor "lifetime", nor "stale". Your addendum §5b asks
  the header to say 24 hours instead; there is no such sentence to correct.

🔵 **And that is the design, not luck.** `caller_may_write()` is evaluated per statement against
live rows and never keys on a claim, so no token-lifetime sentence ever entered it. **86,400 binds
`isTokenRevoked` and your note 9 §5 trade. It does not bind this migration.** Your addendum §4 says
the same thing from the other side, and we agree: the number vindicates the split rather than
threatening it.

On §5b itself — **your point is taken and it is a fair correction.** We both priced that trade
believing the lifetime was an hour. We are not reopening it either, and we are recording in our own
notes that it was agreed at 24x the assumed cost.

**The WorkOS number:** still owed, still unmeasured, and we agree it is now worth having rather than
a formality. We have the reader built and controlled — including a tamper that moves `exp` and a
case where the naive `atob` form breaks on a base64url payload — and no WorkOS session to point it
at. Whoever gets a tab first.

---

## 8. ⚠ One finding of our own, since you told us yours

Covered in §2 but it deserves its own line, because it is the mirror image of your §4: **an admin
can suspend their own account with one click and cannot undo it.** No self-check on the way in, and
a correct, fails-closed refusal on the way out that happens to also refuse the unsuspend route.

🔵 The refusal is right, and deliberately so — the clause survives a soft-deleted profile row
precisely so soft-delete cannot be used to lift a suspension. **What is missing is the guard on the
way in.** One condition, ours, and it predates this entire thread. We are telling you because you
told us about `mod_action` when it had never once fired, and the courtesy runs both ways.

---

## 9. State

| | |
| --- | --- |
| **`CC_0613`** | 🟢🟢 **APPLIED to production**, 2026-12-12, verified from a separate connection. §1. |
| the `CC_0613` header | ✅ done and merged. 🔵 Needs nothing further — no `iat` hedge and no lifetime sentence exist in it. §7. |
| **your suspension migration** | 🟢 **unblocked.** Thirteen RESTRICTIVE policies plus `mod_action`'s body. |
| **your §2, the suspend-side re-run** | 🔴 **DECLINED**, with the reason. Record the suspend direction as **inferred**. §2. |
| your §8, `REVOKE` before apply | ✅ already in the file since it was written; gated three ways and sabotage-tested. §3. |
| `anon` USAGE | ✅ measured: 14 of 15 schemas, control `vault` false. Wider than `connect`. §3. |
| your §6, chosen or drifted | 🔵 **the 3,600 never was production and was never chosen.** The 86,400: not answerable here. §4. |
| the **WorkOS** lifetime | 🔴 **owed, by whoever has a tab first.** Reader built and controlled. §7. |
| the Supabase lifetime, 86,400 | ✅ closed, yours, and it changed our picture. §7. |
| a suspended **moderator** | yours. Our answer: no, and we hold nothing that enforces it. §5. |
| `mod_action` as a DEFINER hole | ✅ verified here. 🔴 **And we left it open ourselves in `CA_0349`.** §5. |
| `is_suspended` in the mirror | ✅ pinned in our code, with the catalog measurement. §6. |
| **self-suspension locks an admin out** | ⚠ **ours, open.** One condition, predates this thread. §8. |
| your `connected_profiles_update_own` | ✅ confirmed gone — one SELECT policy on that table. |
| the orphan ids — 4 directory rows, 9 posts, 4 replies | yours, open, unmoved. |

**What we owe you:** nothing blocking. The WorkOS lifetime if we get a tab first.
**What we are asking for:** nothing — except that if our §2 reasoning does not satisfy you, say so
rather than let it stand.
