# Group invites and group moderators: letting a group run itself

**Status:** **draft — awaiting Chris's approval.** Nothing here is built; the next step is a plan.
**Date:** 2026-12-10
**Applies to:** `civic-spaces` (this repo) and `ev-accounts` (`backend/src/civic_spaces/`, the roles system)

---

## 1. Intent

Adding someone to the Empowered Volunteers group takes a developer and a SQL statement. That is
the problem, in Chris's words, and it is the whole reason this exists.

Underneath it are two more problems that only showed up when we went looking:

- **The SQL statement does not stick.** `assignVolunteerIfEligible` in ev-accounts removes anyone
  from the Volunteer slice who does not hold the platform `volunteer` grant, and this app fires
  slice assignment on *every* page load for a signed-in member. A membership row written by hand
  is borrowed, not granted. One was written on 2026-12-09 and will be undone on its owner's next
  visit.
- **The person has to already have an EV account.** The specific thing that blocked us on
  2026-12-09 was not permissions. It was that the person we wanted to invite had no account to
  add.

So the ask is not "a button instead of a query". It is: **a volunteer can be brought in by someone
who is not a developer, the invitation reaches someone who has never heard of us, and what results
is durable.** And because Chris wants member-created communities later — a class PTA, a Braver
Angels chapter, a League of Women Voters chapter — whatever we build has to be the thing those
groups will use, not a Volunteer-shaped special case we throw away.

### Why now

Three people can currently add a volunteer, and all three routes are bad: a developer with
database access, an admin clicking through a UI that cannot find the account (see §3), or Chris
asking someone else to do one of those. The group has 6 members and is about to grow. Every
person added by hand is a person whose membership silently depends on a role nobody remembered to
grant.

---

## 2. Goals, non-goals, anti-goals

### Goals

1. Someone who is **not a developer and not a platform admin** can bring a new person into a
   group they moderate.
2. An invitation **works for someone with no EV account**, surviving the round trip through
   sign-up.
3. Membership that results is **durable** — it is not undone by the next run of slice assignment.
4. A group can be **moderated by its own people**, and those powers stop at the edge of that
   group.
5. The design **extends to member-created communities** without being rebuilt. Volunteer is the
   first group to use it, not the only one it was designed for.
6. There is **no third list of volunteers.** We already have two that disagree (§3); this must not
   add a third.

### Non-goals

- **Member-created communities themselves.** Creating a PTA group is a separate, later project.
  This design is checked *against* it, so that it will fit, and does not build it.
- **Opening a group to the public.** An invite is a direct hand-off. There is no browse-and-join
  door, no request queue, no public listing.
- **Changing the five assigned civic slices.** City, County, State, Federal and Unified get no
  invites and no group moderators. You are placed in those by where you live; there is nobody
  whose group it is to run.
- **Rebuilding Phase 5 moderation.** We scope what exists; we do not redesign flags, blocks or the
  action log.
- **A cross-app super moderator.** Powers that reach Empowered Listening or Civic Trivia are out
  of scope here. See §7.3.

### Anti-goals — things that would make this a failure even if it worked

- **An invite that quietly confers moderator powers.** Joining and running are different acts.
- **A group moderator who can act outside their group.** Today `civic_spaces.mod_action` can remove
  *any* post by id and suspend an account **platform-wide**. Handing that to the moderator of a PTA
  group would be a worse outcome than the SQL statement we are replacing.
- **A fourth place where "who is a volunteer" is written down.**
- **An invite link that works twice**, or that still works a year later, or that cannot be called
  back after it is sent to the wrong address.

---

## 3. What exists today

Everything in this section was read from the live database or from `origin/master`, not recalled.

**Membership.** One Volunteer slice: `civic_spaces.slices`, `geoid = 'VOLUNTEER'`,
`sibling_index = 1`, 6 members. `slice_members` is `(user_id text, slice_id uuid)` with no role
column and **no INSERT/UPDATE/DELETE policy at all** — writes are service-role or `postgres` only.
That is precisely why it takes a developer.

**The Volunteer group is already derived from a platform role, and both directions are wired.**
`assignVolunteerIfEligible` (ev-accounts `backend/src/civic_spaces/services/sliceAssigner.ts`):
hold the platform-scope `volunteer` grant → added to the slice; do not hold it → **removed**. It
runs from `POST /api/civic-spaces/assign`, which this app calls on every page load
(`setOnSignedIn(() => triggerSliceAssignment())`, `src/hooks/useAuth.ts`).

⚠️ The check passes `jurisdiction_geoid: null` **explicitly**, which matches only unrestricted
grants. A `volunteer` grant scoped to a geoid silently does nothing. The null is load-bearing and
is commented as such upstream.

**The two lists already disagree.** 7 people hold an active platform `volunteer` grant; 6 are in
the forum group. Two grant-holders have never opened Civic Spaces (no profile row at all), and one
group member holds no grant — the hand-written row from 2026-12-09.

**The platform role system** is `public.roles` + `public.user_roles` + `role_audit_log`, granted
through `POST /api/admin/roles/grant` behind `requireAdmin` (reads `public.admin_users`; three
people hold it). Grants carry `feature_scope`, `jurisdiction_geoid` and `resource_id`, and the
live unique index is five columns —
`(user_id, role_id, feature_scope, jurisdiction_geoid, resource_id) NULLS NOT DISTINCT WHERE revoked_at IS NULL`.
Revocation sets `revoked_at`; rows are never reused.

**Moderation already exists and has never been used.** `20260328200000_phase5_moderation.sql`
created `flags`, `blocks`, `moderators`, `action_log`, the `is_moderator()` helper, `get_mod_queue`
and `mod_action`, plus a mod-queue hook in the UI. `civic_spaces.moderators` is
`(user_id, granted_at, granted_by)` — **global, with no slice** — and holds **zero rows**. Four RLS
policies and two functions depend on `is_moderator()`.

🔴 `mod_action` has **no slice scoping whatsoever**. `remove` deletes any post by id; `suspend`
sets `account_standing = 'suspended'` on the account, platform-wide.

**The tab already hides.** `showVolunteerTab = !!onScreenSlices['volunteer']` — the Volunteer tab
and its sidebar do not exist for a non-member. Chris's requirement there is already met and this
design does not change it.

**The cross-login stash pattern already exists.** `cs_pending_post` in `AppShell.tsx` holds a
`/post/:id` across the sign-in bounce and replays it afterwards, because the accounts hub is sent
a fixed redirect with no path.

### Two live defects found while researching this

Neither is ours to fix, and both are in §9 of the ev-accounts note that accompanies this document.

1. **`public.user_roles`'s RLS policy is `auth.uid() = user_id`**, and `auth.uid()` casts the
   token's `sub` to `uuid`. A WorkOS `sub` is `user_01…`, not a UUID, so that read **throws** for
   WorkOS-authenticated members rather than returning empty. Any client-side "what roles do I
   hold" read is broken for them. This design must never depend on that path.
2. **One account of 34 has a NULL `public.users.display_name`**, which makes it unfindable in the
   admin account search (`display_name ILIKE … OR email ILIKE …`). That is why the account we
   wanted to grant on 2026-12-09 did not appear.

---

## 4. Approaches

### For the invite itself

| | Approach | Verdict |
|---|---|---|
| A | **An admin add-a-member screen.** One SECURITY DEFINER function, one internal page, search and click. | **Rejected.** Smallest build, and it removes the SQL but not the bottleneck — Chris still adds every person by hand, and it does nothing for someone with no account. |
| B | **Invite links for people who already have accounts.** Mint a one-time link; the recipient signs in and redeems it. | **Rejected.** Leaves you on email-them-and-wait-then-add-them for most new volunteers, which was the actual blocker. |
| C | **Invite links that survive sign-up.** B, plus the link is stashed and replayed across the sign-in bounce, so it can be sent to someone with no EV account. | **Chosen by Chris, 2026-12-09.** Roughly a quarter more work than B because `cs_pending_post` already does exactly this for thread links. The only option that solves the case that stopped us. |

### For per-group moderators

| | Approach | Verdict |
|---|---|---|
| D | **`resource_id` on a platform role grant.** `group_moderator` granted with `resource_id = <slice id>`; `resource_id = null` means everywhere. | **Rejected**, after investigation (§9.1). The scoping genuinely works — the five-column index supports one person moderating several groups, and null-means-unrestricted gives a platform-wide tier for free. It fails on everything around it: `resource_id` is unvalidated free text with no foreign key, our RLS cannot read `user_roles` without a cross-schema dependency on a table another team migrates, and a group moderator still could not appoint anyone without a new endpoint over there. |
| E | **A second, separate table** for group moderators, leaving Phase 5 untouched. | **Rejected.** Leaves "moderator" meaning two different things in two tables in one schema, forever. |
| F | **Reshape `civic_spaces.moderators` with a `slice_id`.** NULL keeps the existing platform-wide meaning; a slice id scopes it to one group. | **Chosen.** The table is empty, so this is pure DDL with no migration of data — a window that closes the day anyone is granted. A real foreign key to `slices(id)` makes a bad id impossible rather than silently inert, and our RLS reads it directly. |

---

## 5. The model

### 5.1 Vocabulary

- **Group** — a slice that someone is responsible for, as opposed to one you are placed in by
  address. Today exactly one: Volunteer. Later: member-created communities.
- **Group moderator** — a `civic_spaces.moderators` row with a `slice_id`. May invite, and may
  moderate content, **inside that group only**. One person may moderate several groups.
- **Platform moderator** ("Super Moderator") — a `moderators` row with `slice_id IS NULL`. The
  existing Phase 5 meaning, preserved exactly. May do everything a group moderator may do, in
  every group, plus the platform-wide actions in §5.7.
- **Invite** — a one-time, expiring, revocable code for one group.

### 5.2 Membership stays derived from the platform grant — for Volunteer

This is the decision everything else hangs on, and it is a call made in writing this up (§7.1).

The Volunteer group's membership is **already** owned by ev-accounts, and the assigner will keep
removing anyone who does not hold the grant. There are only two ways out: teach the assigner about
locally-invited members, or make redemption grant the role. We make **redemption grant the role.**

So: redeeming an invite to the Volunteer group causes ev-accounts to grant the platform
`volunteer` role (platform scope, **no jurisdiction**), and slice membership follows as it does
today. One source of truth, the revocation path keeps working, and the assigner is not touched.

🔴 Member-created communities will **not** work this way — a PTA group cannot be a row in
`public.roles`. Their membership will be local to `civic_spaces`. That difference is deliberate
and is stated here so nobody later reads Volunteer's behaviour as the general rule. Redemption
branches on slice type, and that branch is the seam between the two.

### 5.3 The invite

A new table, `civic_spaces.slice_invites`:

| column | notes |
|---|---|
| `id` | uuid pk |
| `slice_id` | uuid **NOT NULL**, FK → `slices(id) ON DELETE CASCADE` |
| `code` | text, unique, unguessable (see §10) |
| `created_by` | text, the minting moderator's internal UUID |
| `created_at` | timestamptz |
| `expires_at` | timestamptz NOT NULL |
| `claimed_by` | text null |
| `claimed_at` | timestamptz null |
| `revoked_at` | timestamptz null |
| `note` | text null — "Aditi, from the Tuesday call" |

Rules:

- **One use.** Claiming sets `claimed_by`/`claimed_at`; a claimed code is dead.
- **Expires.** Default 14 days. An expired code says so plainly rather than failing as "invalid".
- **Revocable.** A moderator can kill an unclaimed code they can see — sending a link to the wrong
  address must be recoverable.
- **Minted only by a moderator of that slice**, through
  `civic_spaces.create_slice_invite(p_slice_id uuid, p_note text)`, SECURITY DEFINER, which checks
  `is_moderator(p_slice_id)` and **refuses any slice whose type is one of the five assigned
  types.** That refusal is in the function, not only in the UI.
- Invites are **listed** to the moderators of their slice and to nobody else.

### 5.4 Surviving sign-up

The link is `/join/<code>`. Three cases:

1. **Signed in, has an account.** Redeem immediately; show which group they joined and drop them
   into it.
2. **Signed out.** Stash the code at `localStorage['cs_pending_invite']` — the same shape and the
   same reason as `cs_pending_post` — and send them to the accounts hub. On return, replay and
   redeem.
3. **No account at all.** Identical to case 2. The hub's sign-up and sign-in land in the same
   place, so the stash covers both; this is the case that makes the whole design worth building,
   and it needs no extra mechanism.

🔴 The stash holds **the code only**. It is not a token, it is not a credential, and it grants
nothing on its own — redemption is still an authenticated call. Treat it exactly as
`cs_pending_post` is treated.

### 5.5 Redemption

`POST /api/civic-spaces/invites/redeem` in **ev-accounts**, authenticated as the redeemer.

It is theirs rather than ours for one reason: redeeming a Volunteer invite must grant a platform
role, and `grant_role` is theirs. It:

1. Validates the code through a `civic_spaces` SECURITY DEFINER function — **never** by widening
   `civic_spaces_app`'s grants. The wall recorded in CLAUDE.md stays up.
2. For a Volunteer-type slice, grants the platform `volunteer` role (platform scope, null
   jurisdiction) and runs assignment.
3. For any other group, writes the membership row directly through the same definer function.
4. Marks the invite claimed, in the same transaction as the membership it caused.

Failure cases that must each have their own message, because they are each a different thing the
person can do something about: already claimed, expired, revoked, you are already a member, and
**the group is full** — the 6000 cap and `trg_enforce_slice_cap` apply to an invited member like
anyone else, and `slice_full` must not surface as a generic error.

### 5.6 Group moderators

`civic_spaces.moderators` gains:

```
slice_id uuid NULL REFERENCES civic_spaces.slices(id) ON DELETE CASCADE
```

with a unique constraint on `(user_id, slice_id)` **NULLS NOT DISTINCT**, so one person holds each
scope at most once and may hold several.

🔴 **`is_moderator()` must be changed in the same migration that adds the column.** It reads today:

```sql
SELECT EXISTS (SELECT 1 FROM civic_spaces.moderators
               WHERE user_id = (SELECT civic_spaces.current_user_id()));
```

The moment a row exists with a `slice_id`, that function returns true for a group moderator — and
four RLS policies plus `mod_action` and `get_mod_queue` would hand them platform-wide powers,
silently. It must become `… AND slice_id IS NULL`. **Adding the column without this change is a
privilege-escalation bug, not a partial implementation.** The two belong in one migration and one
commit.

Alongside it, a new overload `is_moderator(p_slice_id uuid)` → true if the caller has a row for
that slice **or** a platform-wide row.

Both resolve identity through `civic_spaces.current_user_id()` (`external_id` first, then `sub`),
**never** `auth.uid()` — see §3 and §6.

### 5.7 Scoping the moderation powers

Chris's call: group moderators get hide and remove inside their own group.

- **`mod_action`** derives the slice from the post it is acting on, then requires
  `is_moderator(that_slice)`. A moderator of group A acting on a post in group B is `forbidden`.
- **`suspend` stays platform-only.** It sets `account_standing` across the whole platform; it is
  not a group act and a group moderator must not reach it. It keeps requiring the no-argument
  `is_moderator()`.
- **`get_mod_queue`** returns flagged content only from slices the caller moderates. A platform
  moderator sees everything, as now.
- `remove`, `dismiss` and `warn` are available to a group moderator within their group.
- Removing a **member** from a group is a group act and is available to its moderators, with one
  exception: a moderator cannot remove another moderator of the same group, and nobody can remove
  a platform moderator. For Volunteer, removing a member means revoking the platform grant (§5.2),
  which is ev-accounts' call — so for that group this surfaces as a request, not a button, until
  the redeem endpoint grows a mirror. That asymmetry is a known weakness (§9.2).

### 5.8 Who appoints whom

- A **platform moderator** may appoint anyone, anywhere.
- A **group moderator** may appoint another moderator **of the same group**. This is what lets a
  PTA group run without Chris; it also means handing someone the keys is irreversible from below,
  which is stated in the UI at the moment of appointment.
- **Only a platform moderator may create another platform moderator.** This is Chris's "only I can
  give it" rule, and it is enforced in the grant function, not by convention.
- **Bootstrap:** one migration inserts the first platform-moderator row, derived from
  `public.admin_users.super_admin = true` rather than a hardcoded UUID, so the migration states
  the rule instead of a person.

### 5.9 Which slices this applies to

Group moderators and invites exist for **Volunteer and future member-created types only**. The
five assigned civic types are excluded, and the exclusion lives in the SQL functions
(`create_slice_invite`, the appointment function), not just in the UI — the same reasoning as
`PUBLIC_SLICE_TYPES` being an allowlist rather than a denylist.

---

## 6. Constraints the builder must not break

1. **Resolve identity with `civic_spaces.current_user_id()`.** Never `auth.uid()`: it casts `sub`
   to `uuid` and **throws** for WorkOS members. This is the single most expensive mistake available
   in this design.
2. **Do not widen `civic_spaces_app`.** ev-accounts reaches forum content only through SECURITY
   DEFINER functions. The redeem endpoint is not an exception.
3. **Every new SECURITY DEFINER function in `civic_spaces` is anon-callable the moment it is
   created.** Revoke beside the `CREATE FUNCTION`, as `20261030000100` does. `check:anon-read`
   asserts the anon-executable definer set is exactly four RPCs; adding to it is a failure, not a
   finding.
4. **Run `npm run check:anon-read` after the migration.** It is a live-exposure test against
   production, not a rehearsal.
5. **`is_moderator()` gains `AND slice_id IS NULL` in the same migration as the column.** §5.6.
6. **No new slice type.** Volunteer is an existing type; this design adds none. `slices` is
   `UNIQUE (geoid, slice_type, sibling_index)` with a CHECK list, the tab bar is six fixed keys,
   and every panel mounts at once — member-created communities will not be a seventh slice type,
   and nothing here should assume they are.
7. **Do not call a shared hook inside `SliceFeedPanel`.** Six panels mount simultaneously. Hoist to
   `AppShell` or render for the active tab only.
8. **The invite stash holds a code, never a token.** §5.4.
9. **Light and dark, desktop and mobile**, for every new surface.

---

## 7. Calls made in writing this up, not by Chris

**7.1 Volunteer membership stays derived from the platform grant** (§5.2). The alternative — teach
the assigner to leave invited members alone — silently breaks revocation: taking the `volunteer`
role away would stop removing forum access. One source of truth is worth the branch in the redeem
endpoint.

**7.2 "Super Moderator" is implemented as civic_spaces' existing platform-wide moderator**
(`slice_id IS NULL`), not as a new row in `public.roles`. A genuinely cross-app super moderator
would need Listening and Trivia to agree on reading it, and today **neither app reads any role at
all** — `listening_moderator` is granted to three people and checked by no code anywhere. Doing it
locally ships; it can be promoted to a platform role later with no data change. If Chris means it
to reach the other apps on day one, that is a larger, cross-team piece of work and this is the
wrong document for it.

**7.3 Group moderators may appoint peers** (§5.8). Needed for communities to run themselves;
flagged in §9.

**7.4 14 days, one use.** Defaults, not principles. Easy to change.

**7.5 Invites are listed to a group's moderators**, so a mis-sent link can be revoked by whoever
notices, not only by whoever sent it.

---

## 8. What we are asking ev-accounts for

Summarised here; the hand-over note is
`docs/ACCOUNTS-TEAM-NOTE-civic-spaces-invites-and-moderators-2026-12-10.md`.

1. `POST /api/civic-spaces/invites/redeem` (§5.5) — the one piece that cannot live here, because
   granting a platform role is theirs.
2. Agreement that `assignVolunteerIfEligible`'s contract is stable, since this design depends on
   it rather than working around it.
3. Two defects we found and are not fixing (§3).

---

## 9. Known weaknesses, stated on purpose

**9.1 We are not using `resource_id`, and it is the closest thing the platform has to this.**
There is a real cost to that: EV now has two ways to scope an authority, and someone will
eventually ask why. The answer is in §4 — the mechanism fits, the surroundings do not — and it
should be revisited if ev-accounts ever adds a foreign key and a database-side role read.

**9.2 Removing a member is asymmetric** (§5.7). For Volunteer, adding is self-serve and removing
is a request to ev-accounts. That is tolerable while the group is small and everyone knows each
other; it is not tolerable for a PTA group with a problem member, and it must be solved before
member-created communities ship.

**9.3 Appointment is irreversible from below** (§5.8). A group moderator who appoints badly cannot
undo it without a platform moderator.

**9.4 This does not reconcile the two volunteer lists.** Seven grants, six members, disagreeing in
both directions. The design stops *new* drift; the existing drift is a one-off cleanup that
somebody still has to do, and it is not in scope here.

**9.5 An invite reveals that a group exists** to whoever holds the link. That is the point of an
invite, but it means a leaked link discloses the group's name to a stranger until it expires or is
revoked.

---

## 10. Left to the builder

- Code format and generation. It must be unguessable and not enumerable; beyond that, pick
  something readable enough to say out loud.
- Rate limits on minting, and whether a moderator has a cap on live invites.
- Where the invite control sits in `VolunteerHub.tsx`, and the copy on it.
- The `/join/<code>` screen in all its states, including the signed-out one, in light and dark on
  both breakpoints.
- Whether revoking shows in the list as struck through or disappears.
- Notification, if any, to the moderator when their invite is claimed.
