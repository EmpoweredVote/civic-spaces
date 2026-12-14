# Handoff — the suspension gate, 2026-12-13

Resume point for the ev-accounts ↔ Civic Spaces suspension work. Everything below was
measured, not assumed; where it was not, it says so.

**Updated 2026-12-13 (afternoon).** Decisions 1 and 2 have been taken and applied; **one
decision remains open**, and it is the one ev-accounts is waiting on. Two claims in the
morning version of this file were wrong and are corrected below, marked ✏.

---

## Applied to production

| | |
| --- | --- |
| **our `20261212000000`** — six `ALTER POLICY` | ✅ applied. `civic_spaces` is 30 of 30 policies `{authenticated}`, 0 `{public}`. |
| **their `CC_0613`** — `connect.caller_may_write()` | ✅ applied, verified identical to `origin/master` first. `SECURITY DEFINER`, `STABLE`, `authenticated` yes / `anon` **no** — they revoked beside their own `CREATE`, so the hygiene warning we built into the preflight never fires. |
| **our `20261213000000`** — the suspension gate | ✅ **applied 2026-12-12.** 13 RESTRICTIVE policies + an in-body gate in `mod_action`. |
| **the synthetic-persona purge** | ✅ **applied 2026-12-12.** 15 of 17 rows hard deleted. |

All merged to `main` 2026-12-13 as **#212** (gate), **#213** (purge record), **#214** (docs),
admin-merged with all four required checks green. `main` now matches production; before that
merge the gate was live with no record in the repo.

---

## DECISION 1 — the gate. DONE.

`supabase/migrations/20261213000000_suspension_gate.sql`, 489 lines, applied after a trial run
against the **real** predicate (the earlier trial used a stub, so a plain `COMMIT`→`ROLLBACK`
re-run was required and was done). Measured after:

- **30 PERMISSIVE + 13 RESTRICTIVE**, all `{authenticated}`; no permissive policy moved
- `mod_action` gated in-body, still `SECURITY DEFINER`, still **not** anon-callable
- `blocks` DELETE and `notifications` still exempt, as designed
- `check:anon-read` **46 PASS / 0 FAIL** before and after

### The control passed BOTH arms

Run as `authenticated` with `request.jwt.claims` set, in a transaction ended `ROLLBACK`:

| arm | `connect.caller_may_write()` | insert |
| --- | --- | --- |
| member **active** | `t` | **SUCCEEDED** |
| same member **suspended** | `f` | **REFUSED 42501** — by name, `posts_insert_requires_standing` |

Observing the success arm first is the whole point: a control that only ever sees the refusal
passes just as well against a gate that refuses everyone.

🔴 **To suspend for a control, write `connect.connected_profiles`, NOT our mirror.** Read from
the catalog, not assumed. The predicate tests `public.users` existence (`deleted_at IS NULL`)
**AND** `NOT EXISTS` a `connect.connected_profiles` row with `account_standing <> 'active'`.
Our `civic_spaces.connected_profiles` mirror is what `mod_action`'s `suspend` branch writes and
what the client reads — it is **not** what the gate reads. Suspending the mirror alone proves
nothing and will read as a passing control.

---

## DECISION 2 — the hard delete. DONE, as 15 of 17.

Authorised as "the 13 synthetic rows + 4 directory rows". **They were not cleanly separable**,
which is why it was stopped, and the final shape reflects that:

| | |
| --- | --- |
| fake posts with no real reply — **hard deleted** | **7** |
| fake posts carrying a **live reply by a real member** (`948304d9`) | **2 — KEPT**, still `is_deleted = true` |
| fake replies / directory rows — hard deleted | **4** / **4** |
| real replies, before and after | **4 → 4** |

`replies.post_id` is `ON DELETE CASCADE`, so the blanket
`DELETE FROM posts WHERE user_id LIKE 'fake-%'` destroys two real members' replies silently,
with no error, irreversibly, on production. The applied script
(`scripts/rehearsal/PURGE-2026-12-12-synthetic-personas.sql`) **derives** its safe set rather
than pasting ids and asserts the real-reply count is unchanged. Two sabotage runs were done
first: the blanket predicate trips the count guard at derivation, and slipping past that trips
the real one by name — *"A REAL MEMBER REPLY WAS DESTROYED: 4 before, 2 after"*.

Swept clean before deleting: nothing forked from fake content, **0** notifications, **0** flags.

### ✏ Two corrections to the morning version of this file

- ✏ **`update_reply_count()` clamps.** It is `GREATEST(reply_count - 1, 0)`, so deleting the
  fake reply on the real launch post could **not** have driven the stored count to `-1`. The
  trap was real in shape — the trigger does not fire on an `is_deleted` flip — but not in that
  consequence. Counts were recomputed explicitly anyway and asserted equal to live.
- ✏ **`replies.parent_reply_id` is ALSO `ON DELETE CASCADE`**, which the FK note omitted; it
  listed only `post_id`. Inert here, because nothing hung off the fake replies — but it had
  never been checked, and a partial FK list is how the `post_id` cascade nearly got missed too.

### The undo script is retired, not deleted

`scripts/rehearsal/UNDO-2026-11-04-unhide-synthetic.sql` now raises instead of running. It was
worse than stale: **11 of its 13 ids no longer exist**, so those `UPDATE`s match zero rows and
report success, and the only thing it could still do is un-hide the **2 posts kept back** —
including `591bfa87`, which asserts how a named, living member of Congress voted. Soft delete
is that post's only remaining barrier and this file was the single thing that lifted it.

---

## DECISION 3 — the suspend-side re-run. ANSWERED: declined, recorded as INFERRED.

**ev-accounts reply 11 §2 (2026-12-13) declines it**, taking the "record it as inferred" option
note 10 offered. 🔴 **The suspend direction of the standing MIRROR is INFERRED, not measured.**
Say so wherever it is cited, and do not ask again — we said we would not.

**Their reason, and it is a good one.** Measured on their side: 14 profiles, 13
`connect.invite_chains` rows, **1 account with no chain row** — and `sanction_invitee` is a
no-op for exactly that shape, so that one account is the only safe subject. It is their
operator's, the root of the invite tree. 🔴 **And suspending it locks them out of the page
needed to unsuspend it**: every admin route runs `requireAuth`, which 403s any standing that is
not `active` *before* `next()`, and the suspend route never compares `:userId` to the actor. A
fresh seeded account does not work either — a plain signup takes the Inform path and creates no
`connect.connected_profiles` row at all, so it cannot exercise the suspend path; making one
that can means hand-writing a connected profile with no chain row, which is more production
identity than the residual risk justifies.

### ✏ What this corrects in the morning analysis

The three-outcome table this section used to carry **overstated the risk**, and the correction
is worth keeping because the mistake is easy to repeat:

🔴 **`connect.connected_profiles.account_standing` is not a mirror of anything — it IS the
suspension.** Setting it is the act. *Our* `civic_spaces` copy is the derived one, written
after. So "mirror written, `connect` not" is not a reachable security case: if `connect` is
unwritten the member is not suspended anywhere, including by their own API's `requireAuth`.
The reachable failure is the other one — **`connect` written, our mirror not** — in which the
member **is** stopped by RLS and merely sees a bare `42501` instead of a read-only notice.

▶ So the inference is about the **cache, not the gate**, and the gate direction is measured
twice over: their gates E and H suspended a real account inside a transaction and watched the
write refused, and our own control did the same from this side. What remains inferred is one
parameterised `UPDATE` — `SET account_standing = $2`, no branch on the value, no second code
path — proven to run with `'active'` and proven to be passed `'suspended'`.

✅ **The write ORDER is now MEASURED** (their reply 12 §1, 2026-12-13). We asked, because their
argument held only if `connect` is written before our copy and neither side had said so out
loud. It is: `setAccountStanding` `await`s the `connect` UPDATE first, then imports and calls
the mirror inside a `try/catch` that logs and never rethrows — and
`adminService.standingMirror.test.ts` records a sequence from both mocks and asserts
`['connect', 'mirror']`, so it pins the **order** rather than merely that both ran.

▶ **So the dangerous window does not exist.** There is no moment when our copy reads `suspended`
while `connect` still reads `active`. The only reachable skew is `connect` suspended with our
cache briefly stale — the direction where the member is already stopped by the predicate and
merely gets a bare refusal instead of a sentence.

🔵 Worth keeping as method: a good argument from the right principle is still not a measurement,
and this one was one line of code away the whole time. Both sides had argued it from the split's
design without reading the ordering.

▶ **This makes the `42501` client work the designed-for case rather than a hypothetical** — see
"Still open" below.

---

## Traps a fresh session will otherwise hit

- 🔴 **`~/.cs-db-url` IS PRODUCTION** (the `postgres` role). Read-only work behind
  `SET default_transaction_read_only = on`; anything that writes goes in a transaction ended
  with `ROLLBACK` unless the operator has authorized the change.
- 🔴 **Never state what another team's file says.** Note 10 §10: three claims were made about
  `CC_0613`'s contents without ever opening it, and all three were false. State what the
  catalog shows, state what was measured, and *ask* what the file says. Reading a function body
  out of `pg_get_functiondef` **is** reading the catalog and is fine.
- ⚠ **`ANON_READ_PUBLIC_PLACE` defaults to a place with zero posts**, so `check:anon-read`
  reports 2 FAIL out of the box that have nothing to do with your change. Use `federal:US`.
- ⚠ **CLAUDE.md says production holds zero friendships. It holds 4.**
- ⚠ **A one-word reply from the operator may be a paste fragment, not an answer.** Pasting a
  DevTools object submits one message per line; `true`, `issuer`, `has_iat` and a bare `:` all
  arrived that way, and two of them were acted on as approval. Re-ask instead. Write console
  snippets as `console.log(JSON.stringify(...))` so the output is one line.
- **Three ways to ask who can write a table, and they disagree.**
  `information_schema.role_table_grants` and `has_table_privilege()` both **over-report
  absence**. Use `aclexplode(relacl)` **plus** `pg_attribute.attacl`. There is exactly one
  column ACL in `civic_spaces`: `notifications.is_read`.
- ⚠ **A migration applied to production is not a migration in the repo.** The gate ran live for
  a day while `main`'s migration list stopped at `20261212000000`. Merge the file promptly or
  the next reader concludes the change does not exist.

## Facts established, so they are not re-derived

- **Access token lifetime: 86,400 s / 24 h**, issuer
  `https://kxsdzaojfaibhuzmclfq.supabase.co/auth/v1` — **our own Supabase project**. Their
  declared 3,600 came from `supabase/config.toml`, which configures the local CLI stack and was
  never edited. WorkOS still unmeasured.
- **`iat` is present on production tokens** — measured, so the withdrawn probe is fully answered.
- **`anon` holds `USAGE` on 14 of 15 schemas** checked; `vault` is the control at false.
- **`is_suspended` is `GENERATED ALWAYS … STORED`** from `account_standing` on our mirror. It
  cannot be written and cannot drift; retiring it is a four-call-site read change, no migration.
  ✏ **No longer the client gate's only input** (2026-12-13): the `42501` latch is a second
  one, and the one that works when the mirror has not been written. Retiring `is_suspended`
  is still a four-call-site read change and still its own decision.
- **BYPASSRLS is eight roles**, two of them `civic_spaces_app` and `ev_api` — both teams' own
  app logins. The gate covers authenticated browser traffic and nothing else, by construction.
- **`auth.users` holds 35 rows, all `provider = email`**, 15 created after the 2026-08-28
  AuthKit cutover. WorkOS users never land in `auth.users` under Third-Party Auth, so **this
  database cannot size the WorkOS cohort** — a limit, not a gap.
- **The client reads `is_suspended`** in `SliceFeedPanel.tsx` (213, 412) and `ThreadView.tsx`
  (149, 336), selected in `useProfile.ts`. The gate exists; it has never been able to fire.

## Still open and untouched

- ✅ **The client gate / `42501` handling — DONE, 2026-12-13.** Chris chose **the generic
  read-only notice**, not a distinct "your account is suspended" state, which is the side of
  the tension `mod_action` was already on. Shipped on `feat/suspended-write-refusal-notice`:
  `isWriteRefusal` (42501, 401 excluded) → a page-wide latch in `src/lib/writeRefusal.ts`,
  set from all four write hooks → `writeGate()` in `writeAccess.ts`, folded into
  `whyNoWrite`'s answer at AppShell's three gates. The refusal **shuts** the door and
  leaves `reason` null, which is `ReplyClosedNotice`'s existing sentence-less branch:
  *"Replying is not available here."*, no control, nothing claimed about standing.
  An already-open composer stays mounted under the notice — PostComposer holds its draft
  in form state, so unmounting it would delete the member's text and replace it with a
  sentence that explains nothing. Volunteer gets its first `isViewOnly` ever.

  🔴 **What was verified, and what was not.** `check:write-access` 64–81 (mutation-tested
  four ways, each red on exactly its own assertion), and the real app driven in Chromium
  light/dark × desktop/mobile on the feed and the thread, 76/76 — **with a control that
  fails a write WITHOUT a 42501** (dev-guest's `TestAccountWriteError`), which is the only
  thing standing between those 76 and a latch that fires on any failed write. The 42501 is
  **forced**, by a dev-only `?refusewrites=1`. `is_suspended` is false for every row in
  production and the predicate's input is `connect.connected_profiles`, so **this is
  evidence about the error path and nothing else**. It is not evidence that an end-to-end
  suspension renders correctly, and nothing available to this repo is.

  ✅ **Both follow-ups are DECIDED AND DONE, 2026-12-13.**

  **1. The distinct suspended state is gone, and the fix was not a string edit.**
  `handleCompose`'s *"Your account is suspended, so you cannot post right now."* was one of
  **three** treatments of one state — the toast, a `disabled` FAB beside it, and a
  `ThreadView` that dropped "Write a reply" with no notice at all. Three call sites reading
  `profile.is_suspended` and disagreeing is not a copy bug with three instances; it is one
  missing input to `writeGate`. `is_suspended` is now its **third argument**, read once via
  `useProfile` hoisted to AppShell and passed to all three gates — **Volunteer included**,
  whose bare `isViewOnly={writeRefused}` was the drift its own comment had warned about and
  would have left it the one surface a suspended member could still write in. A suspended
  member is `isViewOnly`, so they meet the same generic notice as a refused one, on the feed
  and on the thread. Nothing names suspension anywhere.

  🔴 **Why gating on the mirror is sound even though the mirror is unreliable**, since this
  file spends a page saying it is not: reply 12 §1 measured that `connect` is written FIRST,
  so `is_suspended === true` implies truly suspended — **no false positives**, and gating on
  it cannot lock out an active member. Its false NEGATIVES are precisely what the `42501`
  latch catches. Complementary, not alternatives. Unlike the latch, this term is a live read
  and reopens if the mirror clears.

  **2. The generic sentence is surface-aware.** `replyClosedFallbackSentence()` in
  `writeAccess.ts`: "Posting is not available here." on the feed, "Replying is not available
  here." in a thread. Moved out of `ReplyClosedNotice`'s JSX, because being inline is exactly
  why no check could see it.

  ✅ **And the three NAMED action-naming reasons followed, 2026-12-14 — DECIDED AND DONE.**
  Chris took the question this section raised: *change all three, use the drafts.* So
  `replyClosedCopy(reason, surface)` now carries the surface as a **required** argument —
  a missed call site fails `tsc -b` rather than silently taking the thread copy — and
  `signed-out` / `other-place` / `sibling-shard` each have a feed half and a thread half.
  The thread halves are the 2026-11 wording untouched, D-36 included; the feed halves name
  posting. One seam (`perSurface`), no conditional at any call site, and **both halves of
  every pair written out** rather than derived by substitution.

  🔴 **`no-slice` is NOT split and must not be.** It names no action, so both halves would
  be the same string. Assertion **49d** holds it identical on purpose, so a later pass
  "finishing the job" goes red rather than quietly doubling it.

  🔴 **The pin was mis-cited as 51** here, in `writeAccess.ts` and in #220's body — **it is
  49**; 51 is D-04. One slip copied three times, which is what a pointer does. D-36 is now
  pinned twice, **49a** (thread, verbatim) and **49b** (feed): one pin on one surface is how
  the other drifts unseen, which is exactly what happened to the fallback sentence while it
  sat inline in JSX.

  **Why it was worth re-opening a decision**, since the bar should be high: the fallback was
  fixed first and covers the near-unreachable branch — a live `42501`, or an `is_suspended`
  false for every row in production. These three cover the **most-reached** one.
  `'signed-out'` on a public city feed is what every anonymous visitor meets since the public
  read path opened 2026-11-02. The repair had landed on the rare path and left the common one
  saying "Replying" under a control labelled **Post**. (Reachability, not measured traffic —
  there is no analytics here and the claim is not that there is.)

  **And the label, 2026-12-14, one step behind the sentence — now DONE too.** It was raised
  rather than taken when the three sentences landed, on the argument that it names the
  *account* the viewer would connect rather than the keystroke: true of "Connect an account",
  not of the three words after it. Chris took it the same day. The feed now reads **"Connect
  an account to post"**, the thread keeps **"Connect an account to reply"**, and assertion 50
  pins both — its real subject, that neither half says "sign in", is surface-invariant and is
  still checked on both. Two new assertions came with it: **50b**, which fails *both* ways
  (the one action-naming label left behind, or either of the two that name no action —
  "How civic spaces work", "Check the address on your account" — split for symmetry), and
  **50c**, the label's half of 49e: no feed label may name replying, no thread label may name
  posting. Mutation-tested three ways — the pre-change state is caught by all three
  assertions, a gratuitous `other-place` split by **50b alone**, and a `no-slice` label that
  is identical on both surfaces *and* names replying by **50c alone**, which is the case 50b
  cannot see.

  **Verified.** `check:write-access` 89 PASS / 0 FAIL **at that commit** — it is **95** now,
  the two copy passes above having added 49a–49e, 50b and 50c — with 77a–77g new and **mutation-tested
  four ways, each red on exactly its own assertions** — including one finding worth keeping:
  77b looks like a gating test and **is not**. Any case with a non-null `reason` is already
  gated by `reason !== null`, so dropping the whole `|| isSuspended` term leaves 77b green;
  77a is the one that catches it. Measured, not reasoned, and the comment now says so.
  `check:write-refusal` is **100 checks, all pass**, with a new **section 4** that
  route-intercepts our own `connected_profiles` request and reads the feed and the thread in
  two theme/viewport combinations, active arm first. 🔴 It had to intercept: **`MOCK_PROFILE`
  in `devMockData.ts` has no consumer** — a dead export, so dev-guest's profile is null and
  flipping that constant would have changed nothing. Section 4 is evidence the **input path**
  renders correctly and is **still not** evidence of an end-to-end suspension.
- ✅ **Note 11 is sent** (#216) and **answered by their reply 12**. The exchange is closed on
  both sides: *"What we owe you: nothing. What we are asking for: nothing."* Nothing in this
  thread is waiting on either team.
- ⚠ **Theirs, and it is an operational hazard for our operator too:** reply 11 §8 — an admin can
  suspend their own account in one click and cannot undo it. One missing condition, predates
  this thread.
- **`CA_0349` is the prior art on `mod_action`, and it is theirs** (reply 11 §5): that audit
  asked *"does anything call this?"* and answered correctly; ours asked *"what does this
  bypass?"*. The first is no evidence about the second. **A DEFINER inventory is not a DEFINER
  audit.**
- **`REVOKE TRUNCATE`**; **retiring `is_suspended`** (after decision 3, see above).
- **`1bbd2c8b` has pre-existing `reply_count` drift** (stored 0, one live reply), unrelated to
  the purge. It is a real member's post; correcting it is its own decision.
- **The pagefile** — 35.3 GB allocated against a 9.4 GB peak on 16 GB RAM, ~19 GB reclaimable.
  `npm cache clean --force` recovered 8.6 GB on 2026-12-12; **moving Civic Spaces is never the
  fix — it is 0.5 GB**.
