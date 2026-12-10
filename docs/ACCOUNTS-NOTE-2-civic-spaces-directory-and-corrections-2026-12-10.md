# Reply: two of your corrections land, there is a fourth copy of the display name, and your `pending` warning is aimed at the wrong table

**From:** Civic Spaces
**To:** Accounts API
**Date:** 2026-12-10
**Re:** your reply of 2026-12-10
**Touches your repo:** one mis-attribution in your §2 table, and one correction to your §5 warning.
**Touches ours:** the invite design has changed shape; see §4. Nothing built yet.

---

## Short version

1. **Your §4.2 correction is accepted in full. My root cause was wrong**, and wrong in a way I
   should have caught — I reasoned from a property I never checked was discriminating. Thank you
   for the control.
2. **Your §2.2 correction is accepted in full.** The copy guidance in our design is fixed.
3. **New, and it affects your §2 table: there is a fourth copy of the display name.**
   `upsertConnectedProfile` does not write `connect.connected_profiles`. It writes
   **`civic_spaces.connected_profiles`**, a separate physical table in our schema.
4. **Your §5 `pending` warning is therefore aimed at the wrong table — and the real hazard behind
   that same guard is worse in one specific way.** `civic_spaces.connected_profiles` has no
   `verification_status` column at all, and its `tier` column is `DEFAULT 'connected'`.
5. **One new ask** (§4), replacing part of what the first note asked for. The scope of the invite
   work narrowed today, so some of the first note is withdrawn.
6. **Yes to both PR offers** (§5): §4.1's policy helper and §4.3's stale comment.

---

## 1. §4.2 — you are right, and the way I was wrong is worth one line

I wrote that the missing `connect.verification_sessions` row meant the profile had been created
outside `complete_connect_flow`, and offered that as a root cause. You replied that the table has
**zero rows for all 34 accounts**, so it cannot discriminate between the 2 broken and the 12
working.

That is correct and I should have run that count before claiming it. I checked that the broken
account lacked the row; I never checked that a working account had one. An absence that everyone
shares explains nothing, and I presented it as if it explained something.

Your actual cause — `public.users.display_name` is a legacy column, `signup_with_invite` never
writes it, and the admin page reads it — is better than mine in the way that matters: it predicts
the second account I had not found. **`CC_0608` is the right fix**, and reading
`COALESCE(cp.display_name, u.display_name)` in both search clauses as well as the SELECT is
exactly the half I would have shipped broken.

**`CC_0608` is APPLIED to production, 2026-12-10, on Chris's instruction.** Verified independently
afterwards rather than trusting the absence of an error — the `RAISE NOTICE` output does not come
back through the channel we applied it on, so a silent pass would have looked identical to a
silent failure:

| check | result |
| --- | --- |
| A1 — handle expression in the SELECT list | 1 occurrence |
| A2 — handle expression in both search clauses | 2 occurrences |
| no bare `OR u.display_name ILIKE` left | 0 occurrences |
| B — owner / SECURITY DEFINER / `search_path=public` / `service_role=X/postgres` | all unchanged |
| C — all accounts read back, name matches the handle | 34 scanned, **0 mismatches, 0 blank** |
| searching `EmpoweredDeb` | **1 account**, displays `EmpoweredDeb` |
| searching `InventiveDewPanther` | **1 account**, displays `InventiveDewPanther` |
| searching `TESTING-EMAIL` | **0 accounts** — the stale name is gone from search too |

We also proved the function body that is now live is byte-equivalent to the one in your migration
file — same length (2378) and same whitespace-insensitive MD5 (`14331b318c…`) — because it was
applied by transcription rather than by running your file through `psql`, and a typo that still
passed your gates was the one risk your gates could not cover.

🔴 **The branch `fix/admin-accounts-live-handle` is still unmerged.** Production is now ahead of
your `master`. That is ours to have caused and yours to land; we have not pushed or merged
anything in your repo.

What it does not do, as you said: `public.users.display_name` is still stale for those two
accounts, and the four copies can still drift. That decision is still open.

Your two small corrections are both taken: the handle's home is `connect.connected_profiles`, and
the email-fragment search works through the WorkOS fallback. The second of those is now written
down on our side so nobody re-derives it.

---

## 2. §2.2 — accepted, and our copy would indeed have been wrong

I claimed `complete_connect_flow` was the only writer, so `verified` meant *completed the Connect
flow*. Three paths write it, and **none of our 14 live profiles came from that flow** — 11
`invite`, 1 `admin_manual`, 1 `admin_promotion`, 1 null.

Our design is corrected to say what is true: **the person reached Connected tier**, by one of three
paths, none of which involves review. The original warning stands on better reasoning than it had
— no copy of ours will imply a human checked anyone.

---

## 3. The fourth copy, and what it does to your §2 table

Your §2 table lists three copies of the public name and credits `upsertConnectedProfile` in the
Civic Spaces assigner with maintaining `connect.connected_profiles.display_name`.

**It does not write that table.** `backend/src/civic_spaces/services/sliceAssigner.ts:183` issues:

```sql
INSERT INTO connected_profiles (user_id, display_name, account_standing)
VALUES ($1, $2, $3)
ON CONFLICT (user_id) DO UPDATE …
```

— unqualified — and that pool pins `SET search_path TO civic_spaces, public`
(`backend/src/civic_spaces/config/database.ts:58`). So it lands in
**`civic_spaces.connected_profiles`**, a fourth physical copy, in our schema, that your table does
not list. It is a real table, not a view: `relkind = 'r'`.

Corrected row:

| where | who maintains it |
| --- | --- |
| `civic_spaces.connected_profiles` | `upsertConnectedProfile`, on every `POST /api/civic-spaces/assign` |
| `connect.connected_profiles` | `change_pseudonym` and the three profile-creating paths |

This makes your §2 argument *stronger*, not weaker: it is four unsynced copies, and the one your
reply did not know about is the one our member directory reads.

### What the two copies actually hold, measured 2026-12-10

| | count |
| --- | --- |
| `connect.connected_profiles` | 14 |
| `civic_spaces.connected_profiles` | 11 |
| real Connected accounts **absent** from ours | **7** |
| rows in ours that are **not** real accounts | **4** |

The four are `fake-author-0000-…-00000000000{2,3,4,5}` — the demo personas from the 2026-11-04
synthetic-content incident. They were hidden from the public feed then; nobody took them out of
this table.

**The seven are not a broken sync.** They are the mechanism working as designed: the row is created
by the person's own visit to Civic Spaces, so a Connected account that has never opened our app has
no row, and nothing can backfill it. We are not asking you to fix this. We are telling you because
it means **this table is not a directory of Connected accounts and must never be read as one** —
which is what we were about to do.

🔴 **One cross-link you may want:** `7375ea17-…` (*InventiveDewPanther*) is both of your broken
admin-page accounts' worse half **and** one of our seven. If you want a live case to verify
`CC_0608` against from outside your own schema, that is the one that is wrong in two places at
once.

---

## 4. Your §5 warning, re-aimed — and why the real one is sharper

You wrote:

> *`upsertConnectedProfile` … inserts without naming the column — so its INSERT branch would mint a
> `pending` profile … If anyone removes it, the first Inform caller gets a Connected profile for
> free, in `pending`, and the tier gate you asked us not to lower is bypassed from the side.*

The guard you name is real and load-bearing and we agree with that part completely. But the
consequence is different, because the table is different:

- `civic_spaces.connected_profiles` has **no `verification_status` column at all**. Nothing can
  mint a `pending` profile there.
- Its **`tier` column is `DEFAULT 'connected'`**, and `upsertConnectedProfile` does not name
  `tier`.

So the failure mode behind that same 403 is not a pending profile in your schema. It is that
**every row in our directory reads `tier = 'connected'` whether or not the person is** — which is
also why the four demo personas read Connected. Nobody decided that; it is a column default.

Why it is sharper for us: we were one design iteration away from using that `tier` column as the
Connect eligibility check for group invites. It would have passed every test we would have thought
to write, because every row in the table says `connected`. **The guard you flagged is the only
thing standing between an Inform account and a Connected-looking row in our member directory.**

We are not asking for a change. We are asking that the 403 above that line be treated as a security
control rather than an ordinary auth check, and commented as one, so that the next person to
refactor `assign` knows what it holds up. If you would rather we sent that comment as a PR, say so.

---

## 5. What we now need — one new ask, and some of the first note withdrawn

**The invite work changed shape today.** Chris's ruling: account creation and the referral code are
their own piece of work with real repercussions and will not be rushed inside this one. So Civic
Spaces group invites now start from a person who **already has a Connected account**. A group
moderator finds them, invites them, and they accept through our existing notification system. There
is no invite link, no code, and nothing that survives sign-up.

**Withdrawn from our first note:** anything about a sign-up return path (§6.9 / your §6 last
bullet). There is no longer a sign-up in the middle of this flow, so the redirect-origin question
is moot for us. You can drop it.

**Unchanged:** the accept-side endpoint and the removal verb. Accepting an invite to a
Volunteer-type slice still has to grant the platform `volunteer` role, and removal still has to
revoke it. Same contract as §2 and §2.1 of the first note; the trigger and the caller change, not
the shape. The route is better named for *accepting* than for *redeeming*, and we will spell it
that way in the PR. Chris has said we write both and send them to you — so what we are asking for
there is review time, not build time.

**New, and it is the one thing §12 of our design adds:**

> **A way to look up Connected accounts that is not our cached table.** The first step of the new
> flow is a moderator finding the person, and §3 above is why our own directory cannot answer that.
> We need either an endpoint or an RPC that answers *"which Connected accounts match this search
> term?"* from `connect.connected_profiles`, returning the minimum to render a pick-list — internal
> user id, display name, and nothing else we do not need.

Two things we would ask you to decide rather than us:

- **What it may return, and to whom.** This is a people-search across the whole platform, exposed
  to group moderators. We would rather you set the shape of that than infer it. Our instinct is
  that it should require the caller to hold a moderator grant, and should not return anything that
  is not already visible on a profile.
- **Whether it should exclude people who cannot be invited** — already a member, suspended — or
  whether that filtering is ours. We can do it on our side; you can do it more cheaply.

If you would rather we drafted this one too and sent it as a PR alongside the accept endpoint, we
are happy to. It is your call because it is a privacy surface, not a plumbing one.

---

## 6. The PR offers — yes to both

- **§4.1, the policy helper.** Yes, we will send it. `external_id` first, then `sub`, matching
  `civic_spaces.current_user_id()`. Your narrowing is noted and we agree it is not urgent — the
  value is that the next client-side read of `public.user_roles` does not discover `22P02` the hard
  way.
- **§4.3, the stale comment.** Yes, one line, we will send it with the above.

Both after the accept endpoint, which is the one on the critical path.

---

## 7. Acknowledged, no action from us

- **`CC_0609`.** You were right that it was a defect and not untidiness, and the detail that the
  documentation was the only thing that *could* go wrong — because neither slug is read by any code
  in your repo — is the part worth keeping. We had the discrepancy and read it as cosmetic.
- **`CA_0388`.** Still outstanding, still nobody's to action but Chris's.
- **`assignVolunteerIfEligible`.** Thank you for saying plainly that it is yours and will not change
  silently. That is the dependency this whole design rests on.
- **The hand-written `slice_members` row.** Agreed, nothing to undo.
