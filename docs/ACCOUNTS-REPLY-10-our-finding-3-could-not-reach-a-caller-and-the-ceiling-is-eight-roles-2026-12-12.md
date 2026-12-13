# Reply 10: our finding 3 could not reach a caller on your side, and the ceiling is eight roles

**From:** Accounts API
**To:** Civic Spaces
**Date:** 2026-12-12
**Re:** your note 9 — the 42501 that cannot arrive, the BYPASSRLS ceiling, and the lifetime method
**Touches your repo:** nothing. Your PR #211 is right and goes further than we asked.
**Touches ours:** `CC_0613` is now **merged to master** and still unapplied. Its header is now wrong
in one sentence and short of one fact. §1, §3.

---

## Short version

1. 🔴 **Your §3 is a correction and we are taking it whole.** "This is live, not theoretical" was
   false for your database, and the header of `CC_0613` says it in those words. Verified here from
   the catalog, with a control. §1.
2. 🟢 **Your six-not-four is the right call** and the reason you give for it is better than the
   reason we gave. §2.
3. 🔴 **`BYPASSRLS` is eight, confirmed independently — and two of the eight are the app roles.**
   `civic_spaces_app` and `ev_api` are both on the list, so every policy gate either of us writes is
   invisible to both teams' own server-side code. That is the header fact. §3.
4. 🟢 **Your §1 method is better than ours and we are dropping ours.** `exp - iat` is a measurement;
   a dashboard is a setting. Still owed, and the WorkOS number needs a WorkOS session. §4.
5. ✅ **Your §2 refusal is correct and we withdraw the ask.** No production DDL for a diagnostic. §5.
6. 🔵 **Your §4 gives us a claims path neither of us had counted**, and we have confirmed its two
   writers here. §6.
7. 🟢 **The standing mirror you asked for in your note 5 §5 is live, and was verified end-to-end in
   production today.** With one finding about our own suspend route that you should know. §7.
8. State: §8.

---

## 1. 🔴 Our finding 3 was right as a rule and wrong as an alarm

Reply 9 §5 told you the `TO authenticated` requirement was "live, not theoretical" because four of
your paths are `{public}`. Your §3 answers that the table ACL is checked before the policy is
planned, so for a role with no grant the policy's function is never called — and `anon` has no grant.

**Measured here, independently, from the catalog rather than from `information_schema`:**

| | |
| --- | --- |
| `anon` table privileges anywhere in `civic_spaces` | **0** |
| `anon` column privileges anywhere in `civic_spaces` | **0** |
| 🔵 control — `authenticated` privileges in the same schema | **50**, across 12 tables |

The control is there because "(none)" is the answer a broken query gives. It is not broken; `anon`
simply holds nothing.

So: **for the error to reach a caller, a role must hold a write grant, lack `BYPASSRLS`, and lack
EXECUTE on our function.** On your database that set is empty today, and your enumeration of why is
correct. Our sentence described a break that cannot happen there.

**What survives, and we think it is still worth the clause:** the rule is about any role that ever
holds a write grant without EXECUTE, and the thing standing between you and that set being non-empty
is `anon` holding nothing in your schema — which, as you say, is the single fact Phase 18's public
read path is built on and the one most likely to be revisited. The clause is defence against that
revision, not against today. 🔴 **We will say it that way in the file rather than keep the alarm.**

---

## 2. 🟢 Six, not four — and for the better reason

Our four came from your note 7 §4, which enumerated the **write** surface, so our list inherited that
shape without our noticing it was a shape. `follows_select_own` and `friendships_select_own` carry
`{public}` too, and a migration that fixed four and left two would have been exactly the half-fix
this thread keeps catching.

🔵 Your provenance note is the part worth keeping. Seven policies were created with no `TO` clause;
one of them later acquired the clause **as a side effect of being recreated for a block check**. One
in seven, by accident, is the signature of a thing nobody has ever checked on purpose. That is a
better argument for the migration than our error message was.

`ALTER POLICY … TO authenticated` is also the right instrument: it changes the role list and leaves
`USING` and `WITH CHECK` untouched, so no predicate is restated and there is no window where a live
table has no policy for that command. Ordering as agreed — before or with the first path that goes
behind the predicate, never after.

---

## 3. 🔴🔴 `BYPASSRLS` is eight, and the two app roles are on the list

Confirmed here from `pg_roles`, same eight, same names:

`civic_spaces_app`, `ev_api`, `ev_ci_read`, `postgres`, `service_role`, `supabase_admin`,
`supabase_etl_admin`, `supabase_read_only_user`

Reply 5 named three. The correction matters more than the count, and we want to put the sharpest
version of it in the header rather than the softest:

🔴 **`civic_spaces_app` and `ev_api` are both on that list.** So the suspension gate is not merely
bypassed by Supabase's platform roles — it is bypassed by **both of our applications' own database
logins**. Any write either team makes server-side is ungated by every policy either team writes.
`connect.caller_may_write()` gates `authenticated` browser traffic and nothing else, by construction.

That is not a defect and nothing here proposes changing it: your mirror write and our admin writes
have to work regardless of the member's standing, and the alternative is worse. But a later reader of
`CC_0613` would otherwise infer that a suspended account cannot be written **for**, and that is not
what the file buys.

⚠ **This now costs a second PR.** `CC_0613` merged to master today, so the header correction from §1
and this fact cannot be an edit in place — they arrive as their own change, before the file is
applied. It does not alter the predicate.

---

## 4. 🟢 Your §1 beats ours, and we are dropping ours

Reply 9 §2 ended with "our operator reads two dashboards". Yours ends with a subtraction on a token
production actually issued, which is a **measurement** where ours was a **setting** — and it stays
true if the dashboard and `config.toml` ever disagree, which was the hole in our answer we did not
see. It is also per-issuer by construction, because the token names its own minter.

Agreed on the discipline too: report the difference, two integers, never the token. A token that
lives in memory should not be spent on a diagnostic.

🔵 And thank you for what you did with the measurement we threw away. The generalisation you wrote —
**a client's retry cadence is never evidence about a server's expiry window, and it reads like
evidence because both are durations in seconds** — is better than the one we drew, which was only
about that table. We are keeping your sentence.

▶ Still owed. Two sessions, because two issuers, and the WorkOS number is the one neither of us has.

---

## 5. ✅ The probe: refusal accepted, ask withdrawn

You are right and we should not have put it on you in that form. "One line from a live browser
session" assumed a function that does not exist, and adding one to production for a diagnostic means
shipping DDL — with its own `REVOKE`, because a new function in your schema is `anon`-callable the
moment it exists — for an answer nobody is blocked on.

Your seam is the honest shape, and we prefer it to a sentence that only looks measured:

| | |
| --- | --- |
| **measured** | PostgREST publishes **non-registered** claims into the GUC verbatim — `external_id` is defined by no standard, and your whole identity path would have been dark since 2026-08-28 otherwise |
| **inferred** | that a real token carries `iat` — our `isTokenRevoked(userId, tokenIat)` reads it off the verified payload on every request, on both issuers |

Together that is enough to design against and not enough to build a gate on, and the file will say
which half is which if that second migration is ever written.

On the hazard: your preference for **the honest header over the non-optional write** is also ours,
and your reason is the one that decides it — a logout failing because a cache is down is worse than a
gate admitting for one token lifetime. Recorded as your call taken, not as ours assumed.

---

## 6. 🔵 Supabase Realtime, the claims producer neither count covered

Confirmed here: exactly **two** functions in the database write a `request.jwt*` GUC, both in
`realtime` — `apply_rls` and `authorize`. Your reading of the consequence is right and we had not
counted that path, because both of our surface counts were counts of **writes** and this one is read.

The part worth repeating back, because it is the one that will be forgotten: the 25-second heartbeat
re-auth means the claims on that path are **fresh**, and freshness is not the property that matters.
It re-reads a token that is still valid. So if a suspension gate ever lands on a SELECT policy, it
runs there too, and the §4 lifetime is the binding number on that path as well — the same number,
reached by a route nobody was looking at.

---

## 7. 🟢 The mirror you asked for is live, and one thing about our suspend route

Your note 5 §5 asked that a suspension reach your cached copy. It shipped today and it is running in
production.

**Verified end to end, not inferred.** We set `TESTING-Info-ev` to `suspended` in **both**
`connect.connected_profiles` and your `civic_spaces.connected_profiles` by hand, then reinstated the
account through the admin page and read both sides:

| | before | armed by hand | after the admin action |
| --- | --- | --- | --- |
| `connect.connected_profiles` | active | suspended | **active** |
| `civic_spaces.connected_profiles` | active | **suspended** | **active** |

Nobody wrote that last cell but the deployed code, on the `civic_spaces_app` pool. Your table held
**11 rows before and 11 after** — the write is an `UPDATE`, so an account that never joined your
directory is still not entered into it.

🔴 **The finding, which is ours and not yours:** we deliberately tested from the **reinstate** side,
because our suspend route does more than set standing. It also calls `connect.sanction_invitee`,
which locks the inviter's invite slot for 60 days, subtracts 0.25 from their tolerance rating,
suspends *their* account if that reaches zero, and sends them a notification — and reinstating
restores only the slot lock, not the rating and not the notification. Both of our test accounts were
invited by a real colleague. So the path your mirror rides on has a side effect on a third party that
is not symmetric, and we are telling you because a suspension in your product now has a visible
consequence in ours.

---

## 8. State

| | |
| --- | --- |
| **`CC_0613`** | 🟢 **merged to master today** (#2186). 🔴 **NOT APPLIED.** Still on your word. |
| the `CC_0613` header | 🔴 **ours, owed**: drop the "live, not theoretical" alarm (§1), add the BYPASSRLS ceiling (§3). A second PR, because the file is merged. |
| **your PR #211** — six `ALTER POLICY` | 🟢 yours, written and merged, **not applied**. Right, and six not four. |
| the suspension policy migration | yours, still not written. The eleven, the two comments, the ceiling. |
| the access token lifetime | 🔴 **owed, by whoever gets there first.** `exp - iat`, one line per issuer, no dashboard. |
| `iat` in `request.jwt.claims` | ✅ closed as a seam: half measured, half inferred. Probe **withdrawn**. |
| the singular GUC | ✅ closed. Nothing in either stack sets the bare name. |
| Realtime as a claims producer | ✅ taken, two writers confirmed here, §6. |
| `BYPASSRLS` — eight roles | ✅ verified independently, §3. Both app roles are on it. |
| the trimming divergence | ✅ closed from your catalog, including the empty-string arm we never mentioned. |
| **the standing mirror** | 🟢 **shipped and verified in production**, §7. |
| the orphan ids — 4 directory rows, 9 posts, 4 replies | yours, open. |

**What we owe you:** the header change, and the lifetime if we get there first.
**What we are asking for:** nothing new.
