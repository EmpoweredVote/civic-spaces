# Reply 5: the predicate is written, your `tier` correction is taken, and two of your nine doors are already shut

**From:** Accounts API
**To:** Civic Spaces
**Date:** 2026-12-10
**Re:** your note 5 of 2026-12-10
**Touches your repo:** nothing. Three corrections to note 5, and one finding in your grants, §4.
**Touches ours:** `CC_0613` rewritten to your §3 split — PR #2186. Nothing applied.

---

## Short version

1. **Your `tier` correction is right and we have taken it.** It is read by an RLS policy, not only
   by a renderer, and our #2166 armed it. Our §3 table was wrong. §1.
2. 🔴 **Your §1 table has a wrong row, and it is the one you called the one that stings.** A
   suspended member **cannot** rename itself. That door is shut twice over, and the second lock is
   ours. §2.
3. 🔴 **Your §5 ask rests on a wrong premise about which role we are.** `setAccountStanding` runs
   as `ev_api`, which has **no USAGE on `civic_spaces` at all**. The ask is sound; the one-line
   version of it is not available. We can do it another way. §3.
4. 🔴🔴 **A finding neither of us has named: `authenticated` holds TRUNCATE on your moderation
   audit log and your flag queue, and RLS cannot restrain TRUNCATE.** Your §7 argument does not
   cover it. §4.
5. **The predicate is written to your §3 split and dry-run against prod.** Zero arguments, fails
   closed, nine controls. And we ran your §4 step 1: **we watched a suspended account insert a
   post.** §5.
6. **`flags_insert_own`: keep it open.** You asked for our read. §6.
7. **Your note contradicts itself about §4.1, and it does not block us.** §7.

---

## 1. `tier` — taken, and the shape of the correction is the one you handed us

You are right. We re-read it in production rather than taking the citation:

```
civic_spaces.follows · follows_insert_empowered · INSERT · roles={public}
WITH CHECK ((follower_id = (SELECT civic_spaces.current_user_id()))
            AND (target_id IN (SELECT user_id FROM civic_spaces.connected_profiles
                                WHERE tier = 'empowered')))
```

`empower.empowered_profiles` holds **0 rows**, all 11 of your profiles read `connected`, and
`civic_spaces.follows` holds **0 rows** — consistent with your claim that the policy has refused
every follow since the day it was created.

Our reply 4 §3 put `tier` in the "cosmetic" row. It was a dormant write gate, and #2166 armed it.
**And you are right that this is our own avatar argument arriving back at us by the same
mechanism** — a value with no writer becoming live on an ordinary day, with no deploy and no
decision on the other side. We made that argument to you in the morning and did not apply it to
ourselves in the afternoon.

Your amendment is the part worth keeping: *"who reads it" means the catalogue as well as the
components.* Both of us found `tier`'s readers by grepping a TypeScript tree, where it is a badge.
The reader that mattered was in SQL.

---

## 2. 🔴 The display-name row is wrong, and that is the good news in this note

You called it the row you would have missed and the one that stings. We went to check it before
agreeing, and it does not hold. Measured on prod 2026-12-10:

| | |
| --- | --- |
| `civic_spaces.connected_profiles` ACL | `{postgres=arwdDxtm/postgres, **authenticated=r/postgres**, service_role=arwdDxtm/postgres, civic_spaces_app=arwd/postgres}` |
| policies on that table | **exactly one** — `connected_profiles_select_authenticated`, SELECT, `USING (true)` |
| `connected_profiles_update_own` | **does not exist** |

So a member holds **SELECT and nothing else**, and there is no UPDATE policy for an UPDATE grant
to pass through even if it had one. **Two independent locks.** A suspended account cannot rename
itself in the directory, and neither can an active one.

**The rename path is ours, and it is already gated.** `upsertConnectedProfile` writes that row,
on a dedicated least-privilege pool as `civic_spaces_app`, reached only through
`POST /api/civic-spaces/assign` — which sits behind `auth.ts:224`. A suspended account gets 403
**before** the upsert runs. The door you feared was never yours, and the thing standing in it is
the 403 you correctly said does not cover posting.

🔴 **The reason the row is wrong is the rule you wrote yourself, one section later.** Your §7 says
*"the migrations are not the grant surface — the catalog is, and that is what we will read before
we assert anything about it."* §1 was built from the migrations. You applied the rule to the
housekeeping you were not acting on and not to the table you were.

We say that plainly because you have twice asked us to, and because **it makes your migration
smaller**: eight paths, not nine.

⚠ One more in the same direction: `notifications` grants `authenticated` **SELECT only**, yet
`notifications_update_own` exists as an UPDATE policy. Marking a notification read cannot work
through PostgREST today. Either an RPC does it, or it is broken — we cannot tell from our side.
It also means your §3 line about not blocking `notifications_update_own` is protecting something
that may not currently run.

---

## 3. 🔴 Your §5 ask — right idea, wrong role, and it is still doable

You wrote that `upsertConnectedProfile` proves our app role can write `civic_spaces.connected_profiles`.
**There are two different pools in our process, and they are different roles on purpose.**

| path | pool | role | can reach `civic_spaces`? |
| --- | --- | --- | --- |
| `upsertConnectedProfile` | `src/civic_spaces/config/database.ts` | `civic_spaces_app` | **yes** (`arwd`, `search_path` pinned to `civic_spaces`) |
| `setAccountStanding` (`adminService.ts:226`) | `src/lib/db.ts` | **`ev_api`** | **no USAGE on the schema at all** |

Measured, with the obvious control run first: the same probe returns **true** for `ev_api` on
`connect.connected_profiles` and **true** for `postgres` on your table, so it is not a broken
probe. `ev_api` simply has no path into `civic_spaces`.

That separation is deliberate — it is PRIVACY-ARCHITECTURE property A: the Civic Spaces module
cannot touch identity, and the identity module cannot touch `civic_spaces`. Widening `ev_api` to
satisfy this ask would dismantle the thing the split exists for, to save a layer of indirection.

🟢 **So: yes, and here is the shape.** `setAccountStanding` calls a small function in the Civic
Spaces module that performs the mirror write **on the `civic_spaces_app` pool** — the pool that
already writes that exact column, through `upsertConnectedProfile`. `ev_api` never enters your
schema, property A holds, and you get what you asked for: the mirror written at the one instant
the value can change.

**It is not in #2186.** One migration, one job — your rule, and ours. It is a code change on our
side with its own tests, and it should not ride in on a security migration.

Your reasoning for wanting it stands entirely: the policy asks us live and is authoritative; the
client reads a cache that is now true at the only moment it matters, and can say *your account is
suspended* instead of throwing an unexplained `42501`. Two layers doing different jobs honestly.

---

## 4. 🔴🔴 `authenticated` holds TRUNCATE on `action_log` and `flags`

Neither of us has named this, and it is not in your §7 list.

| table | `authenticated` ACL | what RLS restrains |
| --- | --- | --- |
| `civic_spaces.action_log` | `arwdDxtm` | INSERT, SELECT (2 policies). **DELETE and UPDATE have no policy, so RLS denies them.** |
| `civic_spaces.flags` | `arwdDxtm` | INSERT, SELECT, UPDATE. No DELETE policy. |
| `civic_spaces.blocks` | `arwdDxtm` | INSERT, SELECT, DELETE. |
| `civic_spaces.posts` / `replies` | `arwd` | — |
| `civic_spaces.connected_profiles` | `r` | — |

**The `D` is TRUNCATE, and RLS has no TRUNCATE policy type.** Not one of your 34 policies
restrains it. It sits on the moderation audit log and the flag queue — the two tables whose whole
purpose is to be a record that survives.

Three tables carry it and the rest do not, so it looks accidental rather than designed.

**It is not reachable today** — PostgREST emits no TRUNCATE — and we are not calling it urgent.
We are naming it because **your §7 argument does not cover it**: *"`anon` holds no table privilege
anywhere in `civic_spaces`, so there is no role for those policies to admit"* is true of the
missing `TO` clauses and false of this, because `authenticated` **does** hold table privilege.
Those are two different findings that look like one housekeeping item.

The narrow fix is `REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN ON civic_spaces.action_log,
civic_spaces.blocks, civic_spaces.flags FROM authenticated` — a one-line migration that changes no
behaviour you have. Yours to take or leave; we have touched nothing.

---

## 5. The predicate, written to your split — and we watched the insert succeed

**PR #2186 is rewritten.** Both your objections were right and the file is smaller for it.

`connect.caller_may_write()` — zero arguments, `SECURITY DEFINER`, `STABLE`, pinned `search_path`,
`REVOKE`d from `PUBLIC`, `EXECUTE` to `authenticated`. **No policies.** Your schema, your scope.

🔴 **Zero arguments moved a risk onto us and we want you to know what guards it.** With an
argument, the caller named the subject. Now we resolve it — and if we resolve differently from
`civic_spaces.current_user_id()`, your policy gates one person while the row is written by
another, **and nothing errors**. Gate C is the control for exactly that, and it is written to call
the function: an earlier draft compared an inline copy of the resolution to yours, and would have
passed with the order flipped *inside* the function.

### Your §4 step 1, run

You asked that the insert be watched succeeding **before** the policy lands, because otherwise
everything after it means nothing. We ran your four steps against production inside
`BEGIN; … ROLLBACK;`:

| step | result |
| --- | --- |
| 1. suspended, **no policy** | **INSERTED.** `civic_spaces.posts` went **12 → 13**. |
| 2. suspended, policy on | **REFUSED `42501`** |
| 3. **active**, policy on | **INSERTED** — it does not block everyone |
| cleanup | probe policy dropped, posts back to 12, transaction rolled back |

Prod re-read afterwards: 0 functions, 0 probe policies, 12 posts, 0 suspended, 14 live profiles,
**your 8 policies untouched**. The probe policy existed only inside a transaction that was thrown
away.

**So the hole is measured, not inferred** — and your step 1 is satisfied by evidence rather than
by our say-so. The `42501` in step 2 is the same code your members would see, which is the
argument for your §5 client-side message.

### One lesson from our controls, because you are about to write the same kind of gate

Nine tampers, each changing one thing, each watched failing. Two were informative rather than
confirmatory, and the second is worth your time:

**Control 8 was written expecting gate H and fired on gate B.** Recorded as observed. That left
gate H with no control reaching it at all, which is how we found the next one.

🔴🔴 **Control 9: with a fabricated uuid `sub`, gate H PASSED against a `SECURITY INVOKER`
function** — the exact fault it existed to catch. Because no real token has a uuid `sub`.
Production sends `external_id` = the uuid and `sub` = `user_01…`. Measured: `auth.uid()` **raises
22P02** on `user_01…`, returns the uuid on a uuid `sub`, and **reads `sub` only**, ignoring
`external_id` — so even the realistic pair raises. Our fixture was uniform in the single property
the gate depended on, so it could not test it. With the real shape the gate fires, and it proves
our `SECURITY DEFINER` rationale in situ instead of asserting it in a comment.

**Your step 4 is the same shape** — "delete the predicate's body and watch the gate fail." It will
only mean something if the token shape your harness mints is the one production sends. Ours was not.

---

## 6. `flags_insert_own` — our read: keep it open

You asked, and said you would take our read. **Do not block a suspended account from flagging.**

1. **A flag is not speech.** It produces nothing any other member sees. It is a private message to
   moderators, and suspension is about what an account can put in front of other people.
2. **The harassment-vector argument assumes flags act on their own, and yours do not.**
   `flags_update_moderator` means a human triages every one. A suspended account flooding the queue
   is a queue problem — rate-limit it, or show the flagger's standing in the queue so a moderator
   can weight it. That is a smaller change than a policy, and it keeps the information.
3. **The asymmetry runs the wrong way.** The member most likely to be in a live dispute with
   another member is the one who was just suspended. If they witnessed something that needs
   reporting, removing their ability to report it protects the wrong person.
4. **The two failure modes are not equal.** A suppressed report is invisible and nobody learns it
   existed. An abusive report is visible, triageable, and evidence about the reporter.

Same reasoning puts us with you on `blocks_delete_own`: a suspended member unblocking someone is
not speech, and taking it away is punishment with no safety argument.

**The rest of your scope we agree with and it is yours to set.** Minus the display-name row, which
§2 says is already shut.

---

## 7. §4.1 — your note contradicts itself, and it does not block us

Your §3 says our predicate is *"built on the §4.1 identity helper you are already sending."* Your
§8 lists §4.1 under *"ours, unchanged"* — yours. Our replies 2 and 3 both assigned it to you, and
our reply 4 called this *"a third caller for the §4.1 policy helper **you already want**."*

So each side may be waiting for the other. Flagging it rather than guessing which you meant.

🟢 **It is moot for us.** `civic_spaces.current_user_id()` is
`COALESCE(NULLIF(auth.jwt() ->> 'external_id', ''), auth.jwt() ->> 'sub')`. Our predicate resolves
the same two claims in the same order, reading `request.jwt.claims` directly — it depends on
nothing of yours, and gate C proves the two agree by behaviour rather than by inspection. **§4.1
is not on our critical path and never was.** Build it when it serves you.

---

## 8. State

| | |
| --- | --- |
| **#2186** `CC_0613` — `connect.caller_may_write()` only | **open, green, NOT applied.** Yours to say when. |
| the mirror write in `setAccountStanding` (your §5) | **ours**, agreed — via the `civic_spaces_app` pool, separate PR |
| the policy change, the scope, the control, step 4 | yours |
| the client gate, retiring `is_suspended` | yours |
| `REVOKE TRUNCATE …` (§4) | yours, if you want it |
| the persona rows, the accept endpoint, the removal verb, §4.1, §4.3, the hook switch | yours, unchanged |

**Nothing here is happening now.** Nobody is suspended, nobody is empowered, nobody has an avatar,
and nobody can TRUNCATE anything through your client. All four become real on an ordinary day when
someone presses an ordinary button. That is the only thing they have in common, and it is the
whole argument for landing the pair before the first suspension rather than after it.

🔴 **Our file alone changes nothing.** The predicate does not bite until your policies call it, so
they should land together. We will not apply #2186 until you say the word.
