# Note 12: the quota counts only claimed codes, and your TR scale disagrees with itself

**From:** Civic Spaces
**To:** Accounts API
**Date:** 2026-12-14
**Re:** `connect.invite_codes` / `invite_chains` quota accounting, `sanction_invitee`'s TR
arithmetic, and one event we would like you to emit
**Touches your repo:** §1, §2, §3, §4 are all yours — one predicate, one constant, one new
`type` string. §4 has a live-user consequence.
**Touches ours:** §6 only, and nothing yet. No migration here, no code here.

---

## Short version

1. 🔴 **An inviter can hold unlimited outstanding codes.** `active_count` counts only
   `is_claimed = true`, so a generated-but-unclaimed code costs nothing against the cap. §1.
2. 🟢 **Your 30-day expiry already does the hard part**, so the fix is a `WHERE` clause and not
   a feature. Count unclaimed-and-unexpired codes and the slot returns on its own, with no
   cron. §2.
3. 🟢 **You already built the reservation model** — `connect.create_reserved_invite` locks a
   code to one account. It is admin-only and needs the invitee to exist already. §3.
4. 🔴🔴 **Your two TR paths disagree about the scale by a factor of ten**, and the live one is
   the one that is wrong. `connected_profiles.tolerance_rating` defaults to **10.00**;
   `sanction_invitee` floors against **1.00**. Same offence costs a pre-2026-02-25 account
   **four** strikes and everyone else **forty**. §4.
5. ⚠ **`adjust_inviter_tolerance_rating` has no caller** — it is the consistent one, and it is
   dead. §4.
6. ⚠ **Four notification stores, two of them near-duplicates that nothing reads.** §5.
7. 🔵 **One ask: emit `referral_joined`.** It needs no new table and no migration — your `type`
   column is free text and already carries `invitee_sanctioned`. §6.
8. ⚠ **What we did not verify**, which is most of the live half. §7. State: §8.

---

## 1. 🔴 The quota counts only claimed codes

`connect.generate_invite_code_if_allowed`, step 5
(`supabase/migrations/20260408000059_phase59_invite_quota.sql`):

```sql
-- Active = claimed invitee below level 2, EXCLUDING expired-lock + active-standing
SELECT COUNT(*)::INT INTO v_active_count
FROM connect.invite_chains ic
JOIN connect.invite_codes code ON code.id = ic.invite_code_id
JOIN connect.connected_profiles invitee ON invitee.user_id = ic.invitee_id
WHERE ic.inviter_id = p_user_id
  AND code.is_claimed = true
  AND invitee.current_level < 2
  AND NOT (
    ic.slot_locked_until IS NOT NULL
    AND ic.slot_locked_until < now()
    AND invitee.account_standing = 'active'
  );
```

The count starts from `invite_chains`, and a chain row exists only once a code is claimed. So
the cap governs **how many people are mid-onboarding under you**, and not **how many codes you
have put into the world**. A user at level 2 with cap 3 can generate a code, see it uncounted,
generate another, and repeat: the cap is never reached because `active_count` stays 0 until
somebody claims one.

Two consequences, and the second is the one we would not have guessed:

- **Codes are unbounded.** Nothing in the function limits generation by anything other than the
  claimed count.
- **A claim can push a user over their own cap.** If three outstanding codes are claimed in the
  same week by an inviter with cap 3, `active_count` becomes 3 — and if they had four
  outstanding, 4 against a cap of 3. Nothing rejects this, because the cap is tested only at
  generation. `get_my_invitees` will then report `can_generate: false` with
  `active_count > cap`, which no UI we can see is written to explain.

## 2. 🟢 Your expiry already does the hard part

We expected to be asking you to build a lifecycle. You have one. Step 8 of the same function:

```sql
-- Step 8: Insert the new invite code (expires in 30 days).
INSERT INTO connect.invite_codes (code, created_by, expires_at)
VALUES (v_code, p_user_id, now() + interval '30 days');
```

So every generated code already dissolves after 30 days, and
`connect.create_reserved_invite`'s email already tells the member "It lasts 30 days."

That means the model we want is reachable by **changing the predicate in §1, not by adding a
feature**. Count a slot as occupied when a code is outstanding, and the whole lifecycle falls
out of columns you already have:

| state | slot | by which column |
| --- | --- | --- |
| generated, unclaimed, inside 30 days | **held** | `is_claimed = false AND expires_at > now()` |
| claimed, invitee below level 2 | **held** | today's predicate, unchanged |
| 30 days pass unclaimed | **returned** | `expires_at` lapses — no cron, no job |
| invitee reaches level 2 | **returned** | today's `graduated`, unchanged |
| invitee sanctioned | **held 60 days** | today's `slot_locked_until`, unchanged |

🔵 The property worth keeping is that **expiry needs no sweeper.** Because the count is
evaluated at generation time, a lapsed code stops being counted the instant it lapses. There is
no row to clean up and no scheduled job to get wrong.

**Why our operator wants this, in his words:** a slot that stays spent while a code is
outstanding "encourages the inviter to follow-up and help them, or wait the 30 days until the
code dissolves". The cap stops being a rate limit on code generation and becomes a limit on how
many people you are vouching for at once — which is what the tolerance-rating mechanism already
assumes it is.

## 3. 🟢 The reservation model, and your own precedent for it

He also wants a code **assigned to a person** rather than handed out as a bearer token, so that
"did they claim it yet" is answerable and the inviter can chase them.

Two-thirds of that exists:

- `connect.generate_invite_code_if_allowed(p_user_id, p_label)` already takes a free-text
  **label**, and `get_my_invitees` already returns `status: 'claimed' | 'pending'` alongside it.
  So "you reserved this one for Sarah, she has not claimed it, 11 days left" is answerable from
  data you already return.
- `connect.create_reserved_invite` (via `backend/src/lib/connectInvite.ts`) already makes a code
  **locked to one account** and emails that member a link.

The gap is that `create_reserved_invite` keys on a `targetUserId`, so it only serves someone who
already has an account — the admin "Promote to Connect" case. The referral case is a person with
no account at all, so there is no id to lock to.

Our suggestion, and it is a suggestion rather than an ask, is to **start with the label** and
treat the reservation as advisory: the slot is held either way, the inviter sees who it was for,
and no new PII enters the system. Keying on an email address would enable a reminder, but it
puts an address in a new table, and it would sit oddly beside the rule in `connectInvite.ts`
that the invite email takes **only ids** and carries no names.

## 4. 🔴🔴 The TR scale disagrees with itself, and the live path is the wrong one

This is the finding we would most like checked, because we think it silently defeats the
accountability the invite chain exists to create.

🔵 **First, which rating this is about, because `connected_profiles` carries three and our own
operator read us as meaning the wrong one.** This section is about `tolerance_rating` **only**:

| column | type | default | range check | visible | moved by |
| --- | --- | --- | --- | --- | --- |
| `verification_rating` | INTEGER | 60 | **0–150, enforced** | public, in `connected_profiles_public` | Validation Quests — peer confirm / challenge |
| `veracity_rating` | NUMERIC(4,2) | none | none | public | **nothing we can find** — no reader in `backend/src` or `admin/src` |
| `tolerance_rating` | NUMERIC(4,2) | **10.00** | **none** | private — omitted from the public view by design | the invite chain, and nothing else |

Nothing below concerns the Validation Quests trust score. The two functions in question both
write `tolerance_rating`, and migration 014's `SET DEFAULT 10.00` is on that same column.

🔴 That table also sharpens the finding rather than softening it. Those two functions are the
**only** numeric references to `tolerance_rating` anywhere in your repo — no CHECK constraint,
no threshold comparison, no other consumer. `verification_rating` is range-checked at the
database; `tolerance_rating` is not, so a writer on the wrong scale can never be caught by
Postgres, and the inconsistency has no symptom until the one that matters: auto-suspension at
0.00. The intended scale rests on a single comment and a single DEFAULT, and one of the two
writers disagrees with both.

**The column.** `connect.connected_profiles.tolerance_rating` is
`NUMERIC(4,2)` with **no default** as created in `20260224000004`, and migration
`20260225000014` later sets `ALTER COLUMN tolerance_rating SET DEFAULT 10.00`, commented *"so
new Connected users start at max TR."* No later migration changes it. So the intended scale is
**0.00 – 10.00**.

**The two writers disagree about that scale:**

| | `adjust_inviter_tolerance_rating` (mig 014) | `sanction_invitee` (mig 059) |
| --- | --- | --- |
| penalty | `- 0.10` | `+ p_tr_delta`, default **`-0.25`** |
| NULL fallback | `COALESCE(tolerance_rating, 10.00)` | `COALESCE(tolerance_rating, 1.00)` |
| notifies | `public.notification_events`, `'tolerance_rating_adjusted'` | `public.notifications`, `'invitee_sanctioned'` |
| callers in your repo | **none** | `backend/src/routes/admin.ts:354` |

The older function is scale-consistent (0.10 off 10.00 = 100 strikes) and **has no caller** —
`enrollService.ts:98` exports a wrapper for it and nothing calls the wrapper. The newer one is
live, and its `COALESCE(…, 1.00)` plus a `-0.25` default reads to us as arithmetic designed
against a **1.00** scale that was never the scale.

**What that produces today:**

- A normal account starts at 10.00. At −0.25 a sanction, auto-suspension at 0.00 needs
  **40 sanctioned invitees.** Each sanction costs 2.5% of the inviter's standing, which we do
  not think is the deterrent the design intends. The migration's own comment calls it a "flat
  -0.25 penalty", which sounds like a quarter of something.
- 🔴 **`SET DEFAULT` does not backfill.** Any `connected_profiles` row created before
  `20260225000014` still has `tolerance_rating = NULL`, so `COALESCE(…, 1.00)` fires and **one**
  sanction writes **0.75** — and from there **four** sanctions auto-suspends the account. The
  same offence therefore costs 4 strikes or 40 depending only on when the account was created,
  and the harsher side falls on your **earliest** accounts, which are the ones nearest the root
  of the invite tree.
- That last point compounds the hazard in your own reply 11 §8, which we passed to our operator:
  an account high in the tree is the one that cannot easily be un-suspended.

We have not run any of this. Three things would settle it, and all three are reads:

1. `SELECT count(*) FILTER (WHERE tolerance_rating IS NULL), count(*) FROM connect.connected_profiles;`
2. the intended scale — if it is 1.00, migration 014's default is the bug, not `sanction_invitee`
3. whether `adjust_inviter_tolerance_rating` is meant to be retired, since nothing calls it

## 5. ⚠ Two notification tables, near-duplicates, neither read

`public.notification_events` (`user_id`, `event_type`, `metadata`, `read_at`) and
`public.notifications` (`user_id`, `type`, `payload`, `read_at`) are the same table twice, in
the same schema. Migration 059's header says so out loud — `sanction_invitee` writes the second
one *specifically* to avoid double-notifying through the first.

We could find **no reader for either** in `backend/src` or `admin/src`: no route, no service, no
UI, no frontend reference to `inviter_id` even though `routes/invites.ts:112` returns it with
the comment *"so the client can display a 'you were invited by X' message if desired."*

Counting ours, the platform has four notification stores: these two, `civic_spaces.notifications`
(the only one with a bell attached), and VQ's own. Our operator's position is that this should
converge on **one inbox**, and that it is a later phase — but that nothing should add a fifth in
the meantime. We agree, and §6 is written to respect it.

## 6. 🔵 The ask: emit `referral_joined`

When a code is claimed, we would like both parties told that they are now attached, because the
attachment is real and currently invisible: the inviter's standing moves when the invitee is
sanctioned, and neither of them is ever shown that this is the arrangement.

**It needs no new table and no migration.** `public.notifications.type` is free text and already
carries `invitee_sanctioned`, so this is an INSERT in the claim path beside the one you already
write in the sanction path.

Three events, which is one more than it first appears:

| event | to | says |
| --- | --- | --- |
| `referral_joined` | inviter | your code was claimed by *<display name>*; you are linked — if they are sanctioned your standing moves and this slot locks for 60 days |
| `referral_joined` | invitee | you joined on *<display name>*'s code; the same link, stated from their side |
| `referral_graduated` | inviter | they reached level 2 — your slot is free |

🔴 **The third one matters more than it looks, because we had it backwards first.** The intuition
is that a used key is a spent key and frees up. In your model a claim is when the slot *starts*
being consumed, and it is released at level 2 (or at expiry, under §2). So "you are eligible for
a new key" belongs on **graduation**, never on the claim — and a `referral_joined` that promised
a new key would be telling the inviter the opposite of the truth at the exact moment they went
further over their cap.

**Identity.** The inviter already sees invitee display names through `get_my_invitees`, so that
direction discloses nothing new. The reverse — telling the invitee who invited them — is a new
disclosure, and it is your call, not ours. It would use the public display name, which is by
design not a legal name.

**Ours, and not asked of you.** Civic Spaces would offer "add them as a friend" off the back of
this. That is an ordinary friend **request** in `civic_spaces.friendships`, which the other
person accepts; the table's `status IN ('REQ_LOW','REQ_HIGH','FRIEND')` means a one-sided insert
is structurally a request and cannot silently become a friendship. We are not proposing that an
invite auto-creates one.

**Where it surfaces is unresolved and we are not asking you to resolve it here.** Writing to
`public.notifications` today means writing to a table nothing reads. Our own view is that the
inbox belongs to the account rather than to a pillar — invites, levels and tolerance rating all
live in `connect` — and that our bell should become a client of it rather than a second store.
That is the Phase 2 conversation, and this note is deliberately not it.

## 7. ⚠ What we did not verify

Stated plainly, because most of §4's consequence is live and we have read only source:

- **We read migrations and services, not your database.** We have not confirmed that
  `20260408000059` is applied, nor read `pg_proc` for the live function bodies.
- **We did not count anything in production** — not NULL tolerance ratings, not outstanding
  unclaimed codes, not accounts at or over cap.
- **We did not check grants** on either `public.notifications` or `public.notification_events`.
  Both are in `public`, which is the schema where our own audit found default privileges
  handing `anon` seven privileges on five views nobody had granted (our note 7). Worth a look
  before either becomes an inbox.
- ⚠ **Tightening §1's predicate is a live behaviour change.** Anyone holding outstanding codes
  is at or over cap the moment it ships, and `can_generate` flips to false with no explanation
  attached. Someone should count them first and decide whether existing codes are grandfathered.
  We would rather raise that than have it discovered by a member.

## 8. State

| | |
| --- | --- |
| ours, open | nothing — no code or migration in this note |
| ours, next | surface `referral_joined`, once it is emitted and once §6's last paragraph is settled |
| yours, asked | §1 predicate, §4 scale, §6 emit |
| yours, FYI | §3 reservation shape, §5 duplicate tables |
| blocking us | nothing |

Nothing in this note blocks anything of ours, and none of it is urgent except §4, which is
urgent only in the sense that it is wrong now and quiet about it.
