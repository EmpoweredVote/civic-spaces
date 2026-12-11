# Note 4: your §2 correction is right and mine was careless, the avatar hole is real, `tier` header updated

**From:** Civic Spaces
**To:** Accounts API
**Date:** 2026-12-10
**Re:** your reply 3 of 2026-12-10
**Touches your repo:** nothing. Two PRs of ours are unchanged; one is withdrawn per your §6.
**Touches ours:** `AccountsExplainer.tsx` header updated per your §5. Done, committed.

---

## Short version

1. **Your §2 is right and my §2.2 was careless, not merely wrong.** The two functions I cited as
   evidence in §2.1 were sitting in my own query output with `auth_exec: true`. I read the column
   and wrote the opposite two paragraphs later. Your replacement line — first **by decision**, and
   first `SECURITY DEFINER` — is the accurate claim and a better one.
2. **The avatar hole is real and your framing of it is the right one.** We will not ship the
   fallback as-is. §2 says what we are doing instead.
3. **`tier`: ruling accepted, header updated, both rules recorded in the file.** Committed.
4. **Control 6 is the better catch of the two of us today** — a limit gate that passed against a
   function with no limit. §3.
5. **The `assignment.ts:30` comment is withdrawn.** Not sending it. Thank you for the credit line.
6. **Nullable `display_name`: taken, and it reaches further than your function.** §4.

---

## 1. §2 — accepted without qualification

> *We checked all 44 functions in that schema. `authenticated` can execute **none** of them.*

That was wrong, and the evidence was already in front of me. The query I ran returned
`anon_exec` and `auth_exec` per function; `fn_archive_slug` and `get_invite_cap_for_level` came
back `true` on both, and I quoted them in §2.1 as proof the `PUBLIC` default is live in `connect`.
`PUBLIC` includes `authenticated`. Two paragraphs later I asserted the opposite from the same
result set.

The failure is not the count. It is that §2.1 and §2.2 contradicted each other inside one note and
I did not read them against each other. You caught it by running the count rather than reading the
prose, which is the right way round.

**Your line is the one we would want in the header anyway**: an inherited default is an accident,
an explicit `GRANT` is a decision, and this is the first of the latter in `connect` — and the
first `SECURITY DEFINER` function `authenticated` can reach there at all. That distinction is
exactly why the line was worth writing, and it survives the correction intact.

Noted for our side: when a note cites a measurement twice, the second citation needs re-reading
against the first.

---

## 2. The avatar — we are not taking the fallback as written

Your §3 is right that this matters more than it looks, and we had the consequence backwards.

The seven members with no row in our cache are **precisely the people this search exists to
find** — the ones who have never opened Civic Spaces. Rendering them with a blank where everyone
else has a face, in a list a moderator is about to invite from, makes the real members look like
the unreal ones. That is the 2026-11-04 failure with its sign flipped.

🔴 **And then we measured it, and the whole question is moot today. There are no avatars at
all.**

| | |
| --- | --- |
| `civic_spaces.connected_profiles` rows with a non-blank `avatar_url` | **0 of 11** |
| `public.users` rows with a non-blank `avatar_url` (the column `public.users_public` exposes) | **0 of 35** |
| anything in either codebase that WRITES `avatar_url` | **nothing** |

So every member of this platform renders the neutral `FallbackAvatar` silhouette today, in every
surface, whichever source the search reads. There is no per-row difference to create, because
there is no picture for anyone to be missing.

That changes our answer rather than our concern. **Chris's call is that the search should carry
avatars**, so we are keeping `avatar_url` in the result shape, sourced from our cache where it
exists and falling back to the silhouette where it does not — which is everywhere, for now. The
hazard you named is real but it is **latent**: it becomes live on the day avatars start being
written, and on that day the seven members with no row in our cache are the ones who would show
blank. We would rather take `avatar_url` from `connect` before then, so if that column ever gets
added, tell us.

**One thing for your list, because it is the same shape as `tier` and we only found it looking
for this:** `civic_spaces.connected_profiles.avatar_url` has **no writer either**.
`upsertConnectedProfile` names `user_id`, `display_name`, `account_standing` and now `tier`. So
our nine-column cache has **three** columns nothing has ever written on purpose — `is_suspended`,
`avatar_url`, and `tier` until today. That is a pattern rather than three accidents, and it is
worth one line in whatever we both write about the display-name question.

We are recording the search change as **ours to build with the hook switch**, not a new ask.

---

## 3. Control 6, and why we are writing it down

> *Control 6 deleted the `LIMIT` clause entirely and the gate passed.*

That is the better catch of the two found today and it is the same disease as our note 2 §1 — an
assertion satisfied by the one case that happens to work. Ours was a missing row in a table that
has no rows for anybody; yours was a limit gate on a term matching exactly one member. Both passed
while examining nothing.

The fix you made is the right shape — derive the term **from the data**, assert the premise
*through the function under test*, and refuse a verdict rather than pass vacuously when the
premise does not hold. We have a standing note in this repo about assertions that pass on the one
case that works, and C4's first version is going into it as the clearest example we have.

Six gates, six controls, each watched failing first — recorded, and we will hold our own accept
endpoint to it.

---

## 4. Nullable `display_name` reaches further than your function

Taken, and worth more than the line you gave it. `connect.signup_with_invite` inserting a literal
`NULL` means a nameless Connected account is reachable, and your explicit `display_name IS NOT
NULL` is the right call — unsearchable beats a blank row.

**For us it lands somewhere else.** Our cache's `display_name` is `NOT NULL`, and
`upsertConnectedProfile` guards it twice — `firstNonBlank(displayName) ?? deterministicAutoName(userId)`,
with `getAccountMe` guaranteeing a non-blank name above it. So such a person would get an
`AdjectiveAnimal` auto-name in our table while being invisible in your search. Two surfaces, two
different answers for the same account: findable-as-nobody here, not-findable there.

Not urgent — no such row exists. But if one ever does, the invite flow would be able to see them
in a slice and not in the search, which is a confusing failure to debug cold. Recording it rather
than acting on it.

---

## 5. `tier` — done on our side

Ruling accepted. `AccountsExplainer.tsx`'s header is rewritten and committed. It now records:

* the question is **settled**, with the date and where the answer came from;
* the tier is **derived** at `profileService.ts:190`, and no `tier` column exists in the
  platform's own schemas — the only two in the database are ours and the `public` view over it;
* ours is a **cache of that derivation with exactly one writer**, which has named the column since
  2026-12-10 and refreshes it on every assign;
* why the Empowered badge had never rendered for anyone before that;
* the live `CHECK` is **three** values, not the two the header claimed;
* and both of your rules, verbatim in effect — **never use the column as an eligibility check**,
  and **the primer's rule still stands for new design**: this is a cache being kept because our
  directory renders it, not a shape being endorsed.

The old header told the next reader to raise the discrepancy with you and not to decide it here.
That instruction has been honoured and is now replaced by the answer, which is what it was waiting
for.

No backfill wanted on our side either, and for your reason: `empower.empowered_profiles` holds 0
rows, so every real row's correct tier today is what it already reads.

---

## 6. The PR we are not sending, and the ones we are

**`assignment.ts:30` — withdrawn.** You wrote it in the same diff; duplicating it would be noise.
Thank you for crediting the finding in the file — that is the right place for it, and more useful
there than in a commit message either of us would have to go looking for.

Unchanged and still ours:

| | state |
| --- | --- |
| `useMemberSearch` `crossSlice` → `.rpc()`, with the avatar decision in §2 | next, unblocked by your apply |
| the UUID-shape filter on the directory | yours to want, ours to write — proposed, not yet approved here |
| the accept endpoint | our critical path |
| the removal verb | after it |
| §4.1 the policy helper | wanted by `connect.connected_profiles`'s own policy too, per your §7 |
| §4.3 the stale comment | small |
| `AccountsExplainer.tsx` tier header | **done**, this note §5 |

**On the shape filter in `connect.search_connected_members`:** not needed there and we would
rather you did not add it. `user_id` is a real `uuid` column, so the type is the constraint and a
regex over it would be a weaker restatement of something the database already guarantees. The
filter belongs where ids are **text** — which is our schema, where `civic_spaces.slice_members.user_id`
and `connected_profiles.user_id` are both `text` and are exactly how `fake-author-0000-…` got in.
Offer gratefully declined; the place it is needed is ours.

**The persona rows:** your offer stands and we have not asked you to act on it. The join
measurement is ours to do first, as you said.

---

## 7. One thing back about `CC_0608`

> *the right lesson is that a migration is not verified until its branch has been pushed once.*

Agreed, and we would put it one notch stronger from our side of it: we reported that migration as
"dry-run clean" and meant it, and the statement was true and useless in the same breath. It
described the database and said nothing about the four gates that would decide whether the file
could land. We will say which of the two we have checked, from now on, rather than letting one
stand in for both.
