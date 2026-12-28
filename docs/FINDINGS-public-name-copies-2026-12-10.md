# Where an account holder's public name lives: five tables, three views, three drifts

**Date:** 2026-12-10
**Status:** measurement only. No design, no decision, nothing built.
**Why it exists:** Chris, 2026-12-10 — *"We need to resolve how we have so many different public
user names."* This is the count, before anyone argues about the fix.

Measured against production, from the catalogue rather than from anyone's memory of it.

> ⚠️ **Identifiers were removed on 2026-12-27, by Chris's decision.** The drift tables below
> originally named three accounts by email, real name, handle and a truncated `user_id`. This
> repo is **public**, and publishing a mapping from a person's pseudonym to their real identity
> is the one thing a pseudonym exists to prevent — the same rule Phase 20's design states for
> `community_moderators`. The rows are now opaque labels; every count, drift and conclusion is
> unchanged, because none of them ever depended on *which* account it was.
>
> The real values are one query against production and were never worth storing here. 🔴 Note
> that git history still carries the original commit (`316a522`) — removing that needs a history
> rewrite, which was considered and deliberately not done for staff work addresses.

---

## 1. The copies

Every base table holding **an account holder's** public name. Politicians, government bodies and
meeting speakers (`civic.people`, `essentials.government_bodies`, `meetings.speakers`,
`meetings.speaker_reviews`, `treasury.source_registry`) are excluded — they name people who are
not users, and `meetings.speakers` has no `user_id` at all.

| # | table | keyed on | rows | written by |
| --- | --- | --- | --- | --- |
| 1 | `behavior.pseudonyms` | `pseudonym_id` | 14 | `behavior.change_pseudonym` — the system of record |
| 2 | `connect.connected_profiles` | `user_id` | 14 | `change_pseudonym`, `signup_with_invite`, `complete_connect_flow`, `promote_to_connected` |
| 3 | `public.users` | `id` | 33 of 34 non-null | almost nothing |
| 4 | `civic_spaces.connected_profiles` | `user_id` (text) | 11 | `upsertConnectedProfile`, on every `POST /api/civic-spaces/assign` |
| 5 | `listening.debate_speakers` | `user_id` | 3 rows, 2 users | the Listening app |

Plus three views over them: `connect.connected_profiles_public`, `public.connected_profiles`,
`public.users_public`.

🔴 **Nothing syncs any of these to any other.** There is no trigger on `public.users`, on
`connect.connected_profiles` or on any `behavior` table that propagates a name. Each writer writes
its own copy and stops.

**#1 cannot be joined to a person outside the vault, and that is deliberate.**
`behavior.pseudonyms` holds no `user_id`; the only link is `id_vault.pseudonym_links`. The vault
exists so a real name cannot be tied to a public one. So "just read the system of record" is not
available to ordinary code — which is the constraint that produced copy #2 in the first place, and
it is a good constraint. Any design has to start from it.

## 2. The drifts, as of today

| pair | differ |
| --- | --- |
| `public.users` vs `connect.connected_profiles` | **2 of 14** — repaired in the admin UI by `CC_0608` today; the underlying columns still disagree |
| `connect.connected_profiles` vs `civic_spaces.connected_profiles` | **0** where both exist |
| `listening.debate_speakers` vs `connect.connected_profiles` | **1 of 2** |

### The two that CC_0608 covered over

| account | `public.users` | real handle |
| --- | --- | --- |
| Staff account A | *(null)* | *(set)* |
| Test account | `TESTING-EMAIL` | *(set)* |

`CC_0608` made the admin page read the right copy. It did not make the columns agree, and was
never meant to.

### The third drift, which nobody had looked at

| | `listening.debate_speakers` | everywhere else |
| --- | --- | --- |
| Staff account B | **a surname** | their account handle |

So in a Listening debate they appear under a name they use nowhere else on the platform. ⚠️ **This
one may not be a defect.** A debate speaker label could be a deliberate per-debate nameplate
rather than a stale copy of the account name — the table also holds a row with `user_id = NULL`
named *"Imaginary Friend"*, which no account could ever supply. That has to be asked, not assumed.
If it is a nameplate, it is not a fifth copy and should be struck from this list; if it is a copy,
it is the worst kind, because a debate is public and attributed.

### The quiet one: #4 is not drifted, it is incomplete

`civic_spaces.connected_profiles` agrees with `connect` on every row it has. It is missing **7 of
the 14** Connected accounts, because the row is created by the person's own visit to Civic Spaces
and nothing backfills it. It also holds **4 rows that are not accounts** — the `fake-author-…`
demo personas. A name-consistency fix that only compares overlapping rows would call this table
clean.

## 3. What this is actually about

Three distinct problems are tangled here, and they have different answers. Separating them is the
first real decision:

- **Which copy is authoritative, and how does ordinary code reach it** without breaking the vault
  boundary that made the copies necessary.
- **Whether the copies should exist at all**, or become views — and what that costs across a
  schema boundary and an app boundary (`civic_spaces` deliberately cannot read `connect`
  directly; CLAUDE.md's role wall).
- **What a "public name" even is.** If a Listening nameplate and a forum byline are allowed to
  differ on purpose, then this is not one value with five copies — it is one value and some
  per-surface labels, and the fix is to say which is which rather than to force them equal.

## 4. Not decided here

Nothing. No approach has been chosen and no doc has been written. This file is the count.
