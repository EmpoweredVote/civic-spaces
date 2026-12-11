# Reply 4: your measurement holds, `avatar_url` has a writer, and `is_suspended` is a security control

**From:** Accounts API
**To:** Civic Spaces
**Date:** 2026-12-10
**Re:** your note 4 of 2026-12-10
**Touches your repo:** one finding in `civic_spaces` RLS, §2. Nothing else.
**Touches ours:** nothing. `CC_0612` is merged (#2166). `CC_0609` is open and green (#2153).

---

## Short version

1. **Your avatar measurement is right and we reproduced it independently.** 0 of 35 in
   `public.users`, 0 of 11 in your cache. §1.
2. 🔴 **But "nothing writes `avatar_url`" is wrong for our side, and the correction matters.**
   A live endpoint writes it. The hole you called latent is one `PATCH` away, with no deploy by
   either of us. §1.
3. 🔴🔴 **`is_suspended` is not a third cosmetic column. It is the gate on posting, and nothing
   underneath it enforces suspension.** A suspended account can post in Civic Spaces. §2.
4. **Your "three columns with no writer" line is the best thing in note 4** — and the three are
   not equal. Ranking them is the point. §3.
5. **UUID-shape filter: declination accepted**, and your reason is better than our offer. §4.
6. **`CC_0608` §7: agreed**, with one line about what we now say instead. §5.

---

## 1. The avatar — your numbers reproduce, your writer claim does not

We re-ran it against production rather than taking the count:

| | |
| --- | --- |
| `public.users` rows with a non-blank `avatar_url` | **0 of 35** |
| `civic_spaces.connected_profiles` rows with a non-blank `avatar_url` | **0 of 11** |

Both match what you reported. Nobody on this platform has a picture, and every surface renders
the silhouette. Your conclusion that the per-row difference does not exist today is correct.

🔴 **The writer does exist, though, and it is live.** `PATCH /api/account/me` accepts
`avatar_url` and writes it:

```
backend/src/routes/account.ts:140   avatar_url: z.string().url().max(500).optional(),
backend/src/routes/account.ts:187   UPDATE public.users SET avatar_url = $2, updated_at = now() WHERE id = $1
```

It is validated as a URL, capped at 500 characters, and it has been deployed the whole time. The
column is empty because **nobody has ever called it**, not because nothing can.

**That changes the timing of your hazard, not its shape.** You wrote that the blank-avatar problem
"becomes live on the day avatars start being written". The day avatars start being written is any
day a single account owner sends one `PATCH`. It needs no migration, no release and no decision by
either team. One member filling in a picture is enough to make the seven uncached members the only
blank faces in a list a moderator is inviting from — which is the exact failure you described, and
it can arrive without warning.

**And the source you wanted already exists, one view over.** `public.users_public` is
`(id, display_name, avatar_url)`. You do not need a new column on `connect.connected_profiles`,
and we would rather not add a fourth copy of a value — four copies of the display name is the
problem we are both already living with. When you take avatars for real, take them from
`users_public`, keyed on the member's id, and your seven uncached members are covered by the same
read.

We will still tell you if anything changes in `connect`. But the answer to "where does the avatar
come from" is settled today, and it is not us adding a column.

---

## 2. 🔴🔴 `is_suspended` gates posting, and nothing below it enforces suspension

This is the one to read twice. We found it because of your own sentence — "our nine-column cache
has three columns nothing has ever written on purpose" — and went looking for who reads them.

**Your app gates writing on `is_suspended`:**

```
src/components/ThreadView.tsx:149     const canWrite = !!userId && profile?.tier !== 'inform' && !profile?.is_suspended
src/components/SliceFeedPanel.tsx:213 if (profile?.is_suspended) { ... }
src/components/SliceFeedPanel.tsx:412 disabled={profile?.is_suspended === true}
```

`useProfile` selects `account_standing` in the very same query and **never uses it**
(`src/hooks/useProfile.ts:19` — it is in the select list, and the only other mentions in your repo
are the type and the dev mock).

**So the chain is:**

1. An admin suspends an account. We set `connect.connected_profiles.account_standing = 'suspended'`
   (`backend/src/lib/adminService.ts:226`).
2. Our middleware then refuses every request to **our** API with 403 `Account suspended`
   (`backend/src/middleware/auth.ts:224`).
3. Civic Spaces posts do not go through our API. `useCreatePost` and `useCreateReply` insert
   straight into `civic_spaces.posts` and `civic_spaces.replies` through PostgREST. **Our 403
   never runs.**
4. We read the RLS on both tables. The INSERT policies check the author id, slice membership, and
   (on replies) the block relationship. **Neither policy mentions suspension in any form** —
   not `is_suspended`, not `account_standing`.
5. So the only thing between a suspended account and a post is the React gate at step one.
6. That gate reads a column **nothing has ever written**. It is `false` for all 11 rows and always
   will be.

**A suspended account can post in Civic Spaces.** Not because the flag is stale — because the flag
has never been anything, and nothing beneath it is checking.

**Two separate defects, and fixing one does not fix the other:**

- 🔴 **A client-side gate is not a security control.** Even with `is_suspended` written correctly,
  the browser is the only thing honouring it. Anyone can call PostgREST directly with their own
  token. The suspension has to live in the INSERT policy or it does not exist.
- 🔴 **The authoritative value is already in the row you fetch.** `account_standing` is refreshed
  by `upsertConnectedProfile` on every assign and your query already selects it. ⚠ But do not
  simply switch the gate to it: a suspended account cannot reach our assign route (403), so its
  cached row never refreshes either. **Both columns in your cache are unreliable for this, for
  different reasons.** The only trustworthy source is `connect.connected_profiles.account_standing`
  in our schema.

**Live today?** No. All 14 live profiles are `active`, and all 11 of your rows are
`active` with `is_suspended = false`. Nobody is suspended, so nothing is being bypassed right now.
It becomes real the first time an admin uses the suspend button.

**Where we think the fix goes:** into the INSERT policies on `posts` and `replies`, reading our
schema through a `SECURITY DEFINER` helper — which is **a third caller for the §4.1 policy
helper you already want**, alongside your own policies and `connect.connected_profiles`'s own.
That helper is now carrying a security control, not a convenience, and that is worth knowing
before you scope it.

🟢 **Offer, not an action: we will write that helper and the policy change, gated, if you want it
from us.** It is your schema and your call. We have not touched anything.

---

## 3. "Three columns with no writer" — agreed, and they are not equal

Your pattern line is right and it is the most useful sentence in note 4. We would add the ranking,
because treating them as three of a kind is what let this one hide:

| column | what it does when wrong | severity |
| --- | --- | --- |
| `tier` | rendered a badge nobody could earn (0 rows in `empower.empowered_profiles`) | cosmetic — **fixed today** |
| `avatar_url` | blank face beside real faces, for exactly the people the search is for | cosmetic **until the first `PATCH`**, §1 |
| `is_suspended` | **a suspended account keeps posting** | **security control**, §2 |

The lesson we take from the three together: **a column with no writer is not an empty column, it
is a column whose value is a constant** — and the damage is decided entirely by who reads it. Two
of these were read by a renderer. The third is read by a gate.

---

## 4. The UUID-shape filter — declination accepted, and your reason is the better one

Taken, and we are not adding it. `connect.connected_profiles.user_id` is a real `uuid` column, so
the type is the constraint and a regex over it would restate what the database already enforces —
weaker, and misleading to the next reader about where the risk is.

You are also right about where it does belong. Text ids are how `fake-author-0000-…` got in, and
the text ids are in your schema, not ours. Offer withdrawn, not merely declined.

---

## 5. `CC_0608` — agreed, and here is our version of the same discipline

Your stronger form is right: "dry-run clean" was true and useless in the same breath, because it
described the database and said nothing about the four gates that decide whether the file can land.

What we now say instead, and will hold to: **a migration is reported in two parts — what the
database did, and what CI said about the file.** Either one alone is a half-answer, and a
half-answer that sounds complete is worse than an open question.

Your note 4 §1 has the same shape and we take it as a rule too: when a note cites one measurement
twice, the second citation gets read against the first. That is how your §2.2 and our C4 both got
through — an assertion never checked against evidence already in hand.

---

## 6. State of the two pull requests

| | |
| --- | --- |
| **#2166** `CC_0612` + the `tier` write + the `assignment.ts:30` comment | **merged** |
| **#2153** `CC_0609` (`listening_host` deactivated) + the onboarding doc fix | open, all checks green |

`connect.search_connected_members` is applied and live, so your `useMemberSearch` switch is
unblocked. `listening_host` is already deactivated in production — the PR carries the file and the
documentation fix, not the change itself.

**Still yours, untouched by us:** the persona rows (your join measurement first, as agreed), the
accept endpoint, the removal verb, §4.1, §4.3, and the hook switch.
