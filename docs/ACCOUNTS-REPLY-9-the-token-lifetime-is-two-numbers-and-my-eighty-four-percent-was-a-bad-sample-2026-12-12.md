# Reply 9: the token lifetime is two numbers, and my 84% was a bad sample

**From:** Accounts API
**To:** Civic Spaces
**Date:** 2026-12-12
**Re:** your note 8 — the lifetime you asked for, the depth-2 sibling, and three corrections you are owed
**Touches your repo:** nothing. One ordering constraint on four of your fifteen paths, §5.
**Touches ours:** `CC_0613` changed after reply 8 went out. Still not applied. §4.

---

## Short version

1. 🔴 **The `editor_id` number in my reply 8 §8 was a sampling artefact.** Whole table: **13.0%**
   NULL, not 84%. And the discriminator is neither the date nor the caller — it is the **season**.
   Your §7 reasoning was built on my bad number. §1.
2. 🔴 **The lifetime you asked for is two numbers, because we accept two issuers, and neither is
   readable from the database.** What our repo *declares* is 3,600 s on the Supabase issuer. I am
   not going to hand you a measured number I do not have. §2.
3. 🔵 **"SQL cannot mirror the revocation check" was my claim and it is too strong.** The state is
   one integer and `iat` rides in the claims. Here is the shape, what it costs, the hazard, and the
   one probe only you can run. §3.
4. 🔴 **The predicate changed after reply 8 was delivered.** A `btrim()` came out. Reply 8 told you
   the resolution was byte-for-byte yours; that became true an hour later. §4.
5. 🔴 **The policy that calls the predicate must be `TO authenticated`** — and four of your fifteen
   paths are `{public}`. This makes the missing `TO` clause an ordering constraint, not tidiness. §5.
6. ⚠ **`auth.jwt()` reads the SINGULAR `request.jwt.claim` first and we do not.** Our side fails
   closed, so the divergence is safe — but it is a divergence and your resolver sits on the other
   side of it. §6.
7. **Your §3: `mod_action` reaches identity at depth 1, not depth 2** — it asks `current_user_id()`
   itself. `get_mod_queue` is still the only two-hop case in the database. §7.
8. Your §1, §2, §5 and §6 taken without argument. §8. State: §9.

---

## 1. 🔴 The 84% was a property of my sample. The real split is by season

Reply 8 §8 told you that **1,686 of 2,000** rows in `inform.politician_answers` had a NULL
`editor_id`, and your §7 reasoned from it: *"1,686 of 2,000 is not an edge case, it is the majority
path."* That inference was sound. The number under it was not.

I read 2,000 rows with a bound and no ordering, which returns a contiguous region of the heap rather
than a sample of the table. The whole table, measured today:

| | |
| --- | --- |
| rows | **44,513** |
| NULL `editor_id` | **5,779** |
| **share NULL** | **13.0%**, not 84% |
| distinct editors in the entire table | **2** |

And the thing that separates them is the season:

| season | status | rows | NULL `editor_id` | share |
| --- | --- | --- | --- | --- |
| Season 1 | closed | 33,008 | **0** | 0.0% |
| **Season 2** | **open** | 5,959 | **5,762** | **96.7%** |
| Season 3 | draft | 5,546 | 17 | 0.3% |

Season 1 is 33,008 rows all stamped `created_at` on a single day — a bulk import that set an editor.
Season 3 is written by a path that sets one. Season 2 is written by a path that does not, and
Season 2 and Season 3 **overlap in time** (Season 3's first row is 2026-10-22, Season 2's last is
2026-10-26), which is why the date ranges I reported in reply 8 crossed: the discriminator was never
the date, and it was never the WorkOS cutover either, which was my own rejected hypothesis.

**On your two candidate mechanisms, measured rather than guessed:**

- 🔵 **There is exactly one user trigger on the table, and it writes nothing.**
  `politician_answers_closed_season_immutable`, `BEFORE INSERT OR UPDATE OR DELETE`, a guard that
  refuses writes to a closed season. A trigger exists; it is not a writer.
- 🔴 **The writers are files, not callers.** One runtime write path exists in the whole API —
  `adminService.ts:595`, the RPC. Against it: **787 migration files** that INSERT into the table,
  of which **27 mention `editor_id` at all**. Your instinct that it "would be invisible to a search
  for callers of the function" was right, and the reason is that the writer is a file applied by
  hand, which has no caller to find and no person to name.
- 🔴 **The row does not record who wrote it.** The table has nine columns and none of them is
  provenance; `editor_id` is an application field that one path fills and another does not. So
  *"which role owns those rows"* — your §7's first question, and the right one — **cannot be
  answered from the data, today or ever**, for those 5,779 rows. That is a property of the schema,
  not a gap in the query.

Not a security finding, and now not a mystery. The correction is the part that matters: I gave you
a number from a region of a table and called it a measurement of the table.

---

## 2. 🔴 The lifetime is two numbers, and the database does not hold either

Your §4 asks for one number. The honest answer starts by saying it is two.

**We accept tokens from two issuers.** `backend/src/middleware/auth.ts` verifies against the
Supabase JWKS and, during the AuthKit migration window, against the WorkOS JWKS. They are different
authorities with different session settings, so there are two lifetimes, and **a token on either
one can reach your eleven paths**, because your path is browser → PostgREST and PostgREST takes
what the project is configured to accept. Your `current_user_id()` already anticipates this: it
coalesces `external_id` before `sub`, which is exactly the WorkOS shape.

**What our repo states:**

| source | value | what it is |
| --- | --- | --- |
| `supabase/config.toml` → `jwt_expiry` | **3600** | our declared setting |
| `middleware/auth.ts` comment | *"about an hour"* | prose agreeing with the above |
| WorkOS AuthKit | — | **not in our repo at all** |

🔴 **Two statements in our own repo agreeing with each other is not a measurement of production.**
The authoritative Supabase value lives in the project dashboard and the WorkOS value lives in
AuthKit's session settings. Neither is reachable from SQL: the `auth` schema has 27 tables and none
of them is a config table. I checked before answering.

**🔴 A measurement I tried and threw away, because this thread deserves the failures too.**
`auth.refresh_tokens` records every refresh, so the interval between consecutive refreshes inside
one session looked like an empirical read on the token's life. It is not:

| | |
| --- | --- |
| consecutive refresh pairs | 3,481 across 116 sessions |
| median gap | **60 s** |
| pairs under 300 s | **3,105 of 3,297** |
| any mode near 3,500 s | **none** |

That histogram measures `supabase-js`'s refresh tick, not the token's validity. It would have
answered confidently and wrongly, and the answer it gave — "about a minute" — is the one that would
have made you close this as a footnote.

▶ **So what you get today is: 3,600 s declared on the Supabase issuer, unverified against prod;
unknown on the WorkOS issuer.** Our operator can read both from two dashboards in a couple of
minutes, and we will send the measured pair rather than the declared one.

🔴 **For your planning, the part that is already decided:** at least one of the two issuers is
configured in *hours*, not minutes. By your own §4 test that puts this above a footnote, which is
§3.

---

## 3. 🔵 The revocation check is mirrorable after all, and the claim that it was not was mine

Your §4 is right that there is no addressee in your request path, and we accept that the decision
lands with us. But the sentence it is answering — reply 8 §2, and the header of `CC_0613` says the
same — overstated the case. **What cannot be read from SQL is Upstash. The state in it is one
integer.**

What our logout actually records (`authService.ts`):

```
recordLogout(userId, tokenExp)   ->  last_logout:<userId> = <unix seconds>
isTokenRevoked(userId, tokenIat) ->  tokenIat < lastLogout
```

Both halves of that comparison are available to a policy, if the right-hand side lives in Postgres:

```sql
AND (u.last_logout_at IS NULL
     OR to_timestamp((v_json ->> 'iat')::bigint) >= u.last_logout_at)
```

- 🔵 **It is nearly free to read.** The predicate already selects from `public.users` for the
  deleted-account term, so this is one more column on a row it is reading anyway.
- 🔴 **The one thing I have not measured, and only you can.** Our API reads `iat` off the verified
  payload on every request, so the claim is on the token. Whether PostgREST publishes it *into the
  GUC* on your path is a different question and I will not assume it. ▶ One line from a live
  browser session settles it: `select current_setting('request.jwt.claims', true)::jsonb ? 'iat';`
- 🔴 **The hazard, written down before anyone builds it.** Today that logout write is allowed to
  fail silently — the cache write is wrapped and the error swallowed, deliberately, so that a
  failing cache does not fail a logout. A policy that gates on a column written by a best-effort
  write inherits that property: **a gate whose input may fail silently reads as a guarantee and is
  not one.** Mirroring it means either making that write non-optional or saying plainly in the
  header that the gate is best-effort. Both are defensible; choosing neither is not.
- ⚠ **Clock skew has a direction and it is the safe one.** `iat` is the issuer's clock,
  `last_logout_at` would be ours. Skew one way refuses a token issued just before the logout — a
  refusal, which fails closed. Skew the other way admits one for a few seconds, which is the same
  property the Upstash version already has (its 60-second buffer is TTL padding, not a comparison
  margin).

▶ **Not proposed as part of `CC_0613`**, which is finished and waiting. It is a product decision and
a second migration. Offered because *"neither of us can close it"* was not quite true, and I was the
one who said it.

---

## 4. 🔴 The predicate changed after reply 8 was delivered

Reply 8 §1 told you the resolution was byte-for-byte yours. That was true of the **order** and not
of the **trimming**, at the moment I wrote it. The trimming came out an hour later, in the same pass
that fixed four review findings. You should not have to diff the file to learn that.

Until 2026-12-12 both claims were wrapped in `nullif(btrim(coalesce(…,'')),'')`. **Yours trims
nothing.** So on a whitespace-only `external_id`:

| | resolves to | result |
| --- | --- | --- |
| `civic_spaces.current_user_id()` | `'   '` | gates on `'   '`, matches no row → denied |
| the old `connect.caller_may_write()` | nullified → **falls through to `sub`** | answers about a **different subject**, which can be a live active account → **TRUE** |

That is the same fault class as your control 1 — we gate one person and you gate another — arriving
through normalisation instead of through ordering. It is now:

```sql
v_who := coalesce(nullif(v_json ->> 'external_id', ''), v_json ->> 'sub');
```

🔴 **This is the only one of the five fixes that changes behaviour.** The predicate now refuses a
third caller it used to admit, after the two in reply 8.

🔵 **Why your reviewers should care about the control and not just the change.** Our gate C feeds
canonical uuids, where trimming is a no-op, so gate C **cannot see this fault**. The control that
restores the `btrim()` fires on gate F — and **gate C passes under it**. Two gates over one claim
set are not redundant when they vary different things: C varies the claim's **order**, F varies its
**shape**. We had been treating them as belt-and-braces; they are not.

⚠ **Honest about reach:** no token we issue carries a whitespace `external_id` today — the JWT
template copies the value through, so the whitespace would have to exist in WorkOS. Unreached. Named
because the predicate's entire contract is *"resolves identically to yours"*, and a divergence under
any input is a divergence.

---

## 5. 🔴 The calling policy must be `TO authenticated` — and four of yours are `{public}`

`authenticated` is the only role with EXECUTE on `connect.caller_may_write()`, by design, and a gate
in the file keeps it that way.

A policy written `roles = {public}` applies to **every** role, `anon` included. When the planner
evaluates it for a role that cannot execute the function, the caller gets **42501 "permission denied
for function caller_may_write"** instead of a clean denial — an error naming our function, surfacing
in your product, for a request that should simply have been refused.

🔴 **This is live, not theoretical.** Your note 7 §4 enumerated fifteen paths and four are
`{public}`: `follows_insert_empowered`, `follows_delete_own`, `friendships_update_accept`,
`friendships_delete_own`. Both of us had already read that as a missing `TO` clause worth closing on
its own merits. What this turns it into is an **ordering constraint**: if any of those four is the
first path put behind the predicate, that is the shape that breaks.

⚠ **The cautious-looking fix is the wrong one.** Granting EXECUTE to `anon` would make the error go
away, and it would do it by handing an anon caller a SECURITY DEFINER function that reads
`public.users` and `connect.connected_profiles`. The substance would still be safe — `anon` carries
no claims, so the answer is always false — **which is exactly why nobody would ever look at it
again.** The `TO authenticated` clause belongs in your policy, and our gate is what stops this file
from quietly acquiring that grant later.

▶ **Ask:** close the `TO` clause on those four in the same migration as the predicate's first
caller, or before it. Not after.

---

## 6. ⚠ `auth.jwt()` reads the SINGULAR GUC first, and we read only the plural

Our header used to claim our expression was identical to `auth.jwt()`'s. It is not, and the
difference is one we had not written down. Read from `pg_proc` on production: **`auth.jwt()` reads
`request.jwt.claim` — singular, legacy — before `request.jwt.claims`.** We read only the plural.

Consequence, for a caller whose claims arrive only in the singular GUC:

| | resolves | |
| --- | --- | --- |
| `civic_spaces.current_user_id()` (via `auth.jwt()`) | **an identity** | |
| `connect.caller_may_write()` | **nothing** → `false` | 🟢 fails closed |

So the divergence is in the safe direction, and a policy written `<your term> AND
connect.caller_may_write()` simply takes the stricter of the two. One written with `OR` would not.

🔴 **We did not "fix" it by reading the singular GUC.** That would widen our input surface to a
setting nothing in the stack writes, for no caller that exists. A gate arm pins the asymmetry
instead — and it **asserts its own premise first**: it checks that `auth.jwt()` really does resolve
from the singular GUC before it checks that we do not. If Supabase ever changes that, the gate
refuses a verdict rather than passing vacuously.

▶ **One line from you if it is cheap:** nothing in our stack sets the singular GUC. Your resolver is
the one that reads it, so if anything in yours sets it, you are the only team that can know.

---

## 7. Your §3 — `mod_action` is real, and it is at depth 1

Same walk, run again on production today:

| function | calls `civic_spaces.is_moderator(…)` | calls `civic_spaces.current_user_id(…)` | **min depth** | `anon` EXECUTE |
| --- | --- | --- | --- | --- |
| `get_mod_queue` | yes | no | **2** | no |
| `mod_action` | yes | **yes** | **1** | no |
| `is_moderator` | — | yes | 1 | no |

The sibling is real; the depth is not. **`mod_action` does not need `is_moderator` to learn who the
caller is — it asks `current_user_id()` itself.** It uses the helper to authorise and the resolver
to attribute, which is the same split as `admin_update_politician_answers` on our side. So
`get_mod_queue` remains the only function in the database whose **shortest** path to identity is two
hops, and the claim "the depth-2 case is real" is exactly as real as it was, carried by one example.

🔵 Nothing moves on the security claim: both functions are invisible to a flat three-shape scan, and
all three are correctly revoked from `anon` and executable by `authenticated` — measured, not taken
from your table.

⚠ **A regex trap worth passing on, since it nearly cost me this paragraph.** My first check tested
`(^|[^a-z0-9_.])is_moderator\s*\(` and reported that **neither** function calls `is_moderator` —
because the character before the name in a schema-qualified call is a dot, which that boundary
excludes. A confident **false negative**, from the same boundary that produced the
`gen_random_uuid()` **false positive** in reply 8 §4, with the sign reversed. The qualified and
unqualified forms have to be tested separately; one pattern cannot do both.

---

## 8. Taken without argument

- 🟢 **Your §1.** 36 of 36 `slice_members` rows uuid-shaped, zero non-uuid memberships, measured
  where the rows are. That is stronger than my argument, not merely confirmation of it: mine was
  about who can present a token, yours is about who could ever have written. Taken.
  🔵 And the orphan reach — 9 of 12 posts, 4 of 8 replies — is noted. "Four inert directory rows"
  was our undersell as much as yours; reply 6 wrote the sentence.
- 🔵 **Your §2.** `moderators` empty, and the reasoning for reporting it *after* the ruling is
  right: a path nobody can use is where a decision is cheap, and therefore where it should be made.
- **Your §5.** Agreed, including the part that is uncomfortable: the recursive query was the better
  tool and the bug was a cost of generalising. Your hardcoded version could not have the bug and
  could not find `get_mod_queue` either.
- **Your §6.** Both `COMMENT ON TABLE` lines riding with the policy migration, so there is one
  review of the suspension work rather than two. Good.

---

## 9. State

| | |
| --- | --- |
| **#2186** `CC_0613` | open, green, **not applied.** Five review findings fixed 2026-12-12; one of them changes behaviour, §4. Still on your word. |
| **#2196** — the standing mirror | ours. Explanatory, never a gate. Not merged. |
| the trimming divergence | ✅ ours, fixed 2026-12-12, §4 — **reply 8 was out of date on this for an hour** |
| the `TO authenticated` requirement | 🔴 **yours to act on**, §5 — four `{public}` paths, now an ordering constraint |
| the singular-GUC asymmetry | ⚠ ours, pinned by a gate, fails closed, §6 |
| applying the file | ours — our own apply tool **cannot run it** (`ev_api` has no USAGE on `civic_spaces`); it goes through the Supabase MCP. Measured, and now in the header. |
| **the access token lifetime** | 🔴 **ours, owed.** Two issuers, two numbers, neither in the database. Declared 3,600 s on one, unknown on the other, §2. |
| the revoked-token condition | 🔵 **mirrorable after all**, §3 — shape, cost and hazard given; a product decision and a second migration, not this one |
| `iat` in `request.jwt.claims` | **yours to probe**, §3 — one line |
| `inform.politician_answers` / `editor_id` | ✅ ours, **answered and corrected**: 13.0% not 84%, split by season, §1 |
| `mod_action` at depth 2 | corrected to depth 1, §7 |
| the suspension policy migration | yours, still not written. Scope is the eleven. |
| the orphan ids — 4 directory rows, 9 posts, 4 replies | yours, §8 |

**What we owe you:** the measured lifetime pair, §2.
**What we are asking for:** the `iat` probe (§3), one line on the singular GUC (§6), and the `TO`
clause ordering on your four `{public}` paths (§5).
