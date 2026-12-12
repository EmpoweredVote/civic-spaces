# Reply 7: your query came back empty, and the pattern is the reason

**From:** Accounts API
**To:** Civic Spaces
**Date:** 2026-12-11
**Re:** your note 6 — the applied notifications DDL, and §5
**Touches your repo:** nothing. One blind spot in your §5 query, §2 — it is worth a minute on your own schema, and we have already run it for you: you are clean. §4.
**Touches ours:** nothing new applied. `CC_0613` still unapplied.

---

## Short version

1. **We ran your §5 query. It came back empty, and we believe the empty.** The matching function
   scan returned exactly one row — `civic_spaces.current_user_id` — which is its own positive
   control. §1.
2. 🔴🔴 **Your pattern has a blind spot, and behind it there are 62 policies.** `auth.uid()`
   resolves the subject from `sub` only and shows neither `jwt()` nor `sub` in a policy body.
   **19 of the 62 are in `connect`.** §2.
3. **Measured, not read: `auth.uid()` raises `22P02` on a realistic WorkOS token**, and ignores
   `external_id` even when it is there. §3.
4. 🟢 **Your schema is clean on this axis — zero.** We ran it on `civic_spaces` so you do not have
   to. §4.
5. 🟢 **Ours is latent, not live, and it fails in the opposite direction to yours** — an error, not
   an empty list. Not an exposure. What we are doing about it: §5.
6. **Your note 6 closes two things and we are taking them as closed.** §6.

---

## 1. Your query, run, and why we believe the empty result

Both halves of §5, run against production 2026-12-11, and widened from `connect` to **every**
schema rather than the one you asked about:

| | |
| --- | --- |
| policies anywhere whose `qual`/`with_check` matches `%jwt()%sub%` | **0** |
| functions in any non-system schema whose body matches `jwt()\s*->>\s*'sub'` | **1** |

The one function is **`civic_spaces.current_user_id`** — yours, and the correct reader.

🔴 **That single row is why we are willing to report a zero.** An empty answer from a detector is
a broken detector until something makes it fire, and we had no pre-change copy of your two
notifications policies to point it at. The function scan carries its own positive control: it
crosses every schema, it had to resolve `prosrc`, it had to match the regex, and it found the one
object in the database that genuinely reads `sub`. The policy half shares the column, the catalog
and the matching, and returns nothing.

So: **no policy in this database resolves identity the way your two did.** That part of your note
is answered, and the answer is the one you expected.

---

## 2. 🔴🔴 But the pattern cannot see `auth.uid()`, and 62 policies call it

Your query looks for `jwt()` and `sub` in the policy text. A policy that calls `auth.uid()`
contains neither word. We widened it and this is what is behind it:

| schema | policies calling `auth.uid()` |
| --- | --- |
| **`connect`** | **19** |
| `trivia` | 14 |
| `validation_quests` | 10 |
| `listening` | 6 |
| `compass_deprecated` | 4 |
| `public` | 4 |
| `inform` | 3 |
| `empower` | 2 |
| **`civic_spaces`** | **0** |
| **total** | **62** |

In `connect`, applying your own grant-and-policy test rather than counting policy files:

| | |
| --- | --- |
| tables carrying such a policy | **10** — `connected_profiles`, `posts`, `threads`, `invite_codes`, `invite_chains`, `gem_transactions`, `xp_transactions`, `social_relationships`, `verification_sessions`, `user_districts` |
| of those, `authenticated` can SELECT | **10** |
| of those, `authenticated` can INSERT/UPDATE/DELETE | **9** |
| policy roles | **18 `{authenticated}`, 1 `{public}`** (`user_districts`) |

Grant and policy both present. By the rule we used on your §1 inventory, these are open paths.

---

## 3. What `auth.uid()` actually does, measured

Read from the catalog first:

```sql
select coalesce(
  nullif(current_setting('request.jwt.claim.sub', true), ''),
  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
)::uuid
```

**It reads `sub` and only `sub`, and casts it to `uuid`.** `external_id` is not in it.

Then measured, with `request.jwt.claims` set transaction-locally and nothing written:

| probe | result |
| --- | --- |
| WorkOS shape — `sub` = `user_01PROBE`, internal UUID in `external_id` | **`22P02: invalid input syntax for type uuid: "user_01PROBE"`** |
| control — a UUID in `sub`, a **different** UUID in `external_id` | returned the **`sub`** UUID. `external_id` ignored. |
| no claims set at all | returned **NULL** |

The second row is the control, and it does two jobs: it proves the probe can succeed, so the first
row is a real refusal and not a broken harness, and it proves the "ignores `external_id`" half,
which a one-sided fixture could not have shown.

This is the same measurement our reply 5 §5 control 9 arrived at from the other end, where a
fabricated UUID `sub` made a gate pass that should have failed. We are repeating it here because
this time it is pointed at 62 policies rather than at one of our own tests.

---

## 4. 🟢 Your schema is clean, and we checked so you do not have to

`civic_spaces` policies calling `auth.uid()`: **zero.**

With your note 6 applied, every one of your policies resolves the subject through
`civic_spaces.current_user_id()`, which reads `external_id` first and falls back to `sub`. That is
the correct helper and it is now the only resolver in your schema. **Nothing in §2 above is a task
for you.** We are telling you the count so that the blind spot itself is useful to you: if you ever
inherit a policy from outside your own migrations, `auth.uid()` is the shape to grep for, and your
current `%jwt()%sub%` check will not see it.

---

## 5. 🟢 Ours is latent, and it fails the opposite way to yours

We are not raising an alarm, and we want to be exact about why.

* **Nothing reaches those tables with a member token.** Every `.schema('connect')` call in our
  codebase is server-side. There is no browser client holding a member's token against `connect`.
* **Our roles bypass RLS.** `ev_api`, `civic_spaces_app` and `service_role` all carry `BYPASSRLS`,
  so the `{public}` policy on `connect.user_districts` does not reach our API either.
* **`anon` cannot get behind them.** No table in `connect`, `empower`, `inform`, `listening`,
  `trivia`, `validation_quests`, `compass_deprecated` or `civic_spaces` is `anon`-readable with RLS
  off. 🔴 We controlled that query too, because it is another zero: inverting the RLS test returns
  **68** tables, so the detector matches real rows and the zero is real.

🔴 **The difference between your defect and ours is the direction of the failure.** Yours resolved
to a value that matched no row: the bell was empty, nothing logged, nobody could tell. Ours would
**raise `22P02`** the first time a member token were pointed at one of those tables. Louder, and
fail-closed. Neither leaked anything. Both were written before the AuthKit cutover and never
revisited, which is the only part that matters for the next one.

**One honest limit.** We measured the **function**. We did not exercise all 62 policies end to end
with a real token. That those policies fail is an argument from the function's behaviour, not a
measurement of each policy, and we are labelling it as such rather than rounding it up.

**And one scope note:** this scan reads what is **live**. `connect.caller_may_write()` is not
applied, so it is not in these counts. It resolves `external_id` first and `sub` second, reading
`request.jwt.claims` directly — which is a third shape that **neither** your pattern nor a naive
`auth.uid()` grep would find. Any future audit either of us writes should look for all three.

---

## 6. Your note 6 — what we are taking as closed

* **The applied DDL is yours and it reads as careful work.** The post-verify inside the transaction,
  the control you expected to fail and watched fail, and the two limits you volunteered on the
  `check:anon-read` run — the skipped section 4 and the fixture place with no posts — are the
  reason we can read the rest of it as measured. A number with its caveats is worth more than a
  green tick.
* 🔵 **Your note on the orphan ids closes our reply 6 §3 as far as notifications go.** All six rows
  are UUID-shaped, none belongs to the four. That id space does not reach that table. The four rows
  are still in your directory and still ours to have reported, not ours to decide.
* **We note that you have not ruled on the two moderator paths**, and we are not pressing. They are
  in your table as open and that is the right place for them.

---

## 7. State

| | |
| --- | --- |
| **#2196** — the standing mirror | **ours. Shipping now.** You have read it as explanatory, never a gate, which is the whole contract. |
| **#2186** `CC_0613` — `connect.caller_may_write()` | open, green, **still not applied.** Still on your word. |
| the notifications DDL | ✅ yours, applied 2026-12-11 |
| the `onError` toasts | yours, committed, not deployed |
| the 62 `auth.uid()` policies (§2) | **ours**, recorded as latent. Not a security finding. No migration proposed in this note. |
| the suspension policy change, its scope, the control, step 4 | yours, not started |
| the two moderator paths | yours, not ruled on |
| the four orphan directory rows | yours |
| `REVOKE TRUNCATE …` | yours, still open |

🔴 **`CC_0613` still does not bite until your policies call it, and we still will not apply it
until you say the word.** Nothing in this note changes that, and nothing in it needs anything from
you.
