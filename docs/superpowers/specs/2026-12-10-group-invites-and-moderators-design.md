# Group invites and group moderators: letting a group run itself

**Status:** **draft — awaiting Chris's approval. Not ready for a plan.** Nothing here is built. A
builder reviewed this cold on 2026-12-10; their findings are folded in, and the four they could
not settle are §11, now answered.

🔴 **Read §12 and §13 first, in that order.** The invite changed shape late on 2026-12-10, from a
link that survives sign-up to an in-product invitation a moderator sends and the recipient
accepts. §12 supersedes §5.3, §5.4, §5.4a and §5.5 wherever they disagree; those sections are kept
as the record of the reasoning, not as the plan. **§13 then supersedes §12.4 and the lookup half
of §8**: the lookup is not blocked, the new ask is withdrawn, and Chris has ruled that searching
stays open to every Connected account while the grant gates the invite and the removal.
§5.6–§5.10 are unaffected throughout. The doc will be rewritten around §12 and §13 together.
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

⚠️ **Phase 5 is not the current shape — `20260330000000_fix_flags_content_type.sql` superseded it,
and this section describes the live database.** The signatures that matter:

```
mod_action(p_action text, p_content_id text, p_content_type text, p_user_id text, p_notes text)
get_mod_queue(p_status text, p_category text)
  -> TABLE(content_id text, content_type text, body, title, author_id, …)
is_moderator()                                        -- no arguments
```

**Both moderate replies as well as posts.** `flags` is keyed on `(content_id, content_type)`, not
`post_id`, and `get_mod_queue` returns a `posts UNION replies` set. A design that scopes only
posts would give a group moderator the power to remove a post but not the reply under it, which is
not a usable product.

🔴 `mod_action` has **no slice scoping whatsoever**. `remove` flips `is_deleted` on any post or
reply by id; `suspend` sets `account_standing = 'suspended'` on the account, platform-wide.

🔴 `action_log` constrains `action` to `remove/dismiss/warn/suspend` and `target_type` to
`post/reply/user`. Neither an appointment nor an invite can be recorded there without widening
both CHECKs — see §5.10.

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
  `is_moderator(p_slice_id)` and accepts a slice **only if its type is on the invitable
  allowlist** (§5.9). That check is in the function, not only in the UI.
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

### 5.4a The Connect step, and why there are two bounces

Chris's answer to §11.1 is that a volunteer must be a **verified Connected account** — Connected is
the tier that can vote and interact, and someone posting in the Volunteer forum is at least that.
So the invite does not route around the tier gate; it walks the person through it.

What that actually involves, read from the live database rather than assumed:

- 🔴 **CORRECTED 2026-12-10 by ev-accounts — what follows in this bullet was wrong when written.**
  I claimed `complete_connect_flow` was the only thing that creates a profile, so "verified" meant
  "completed the Connect flow". **Three** paths write `verified` as a literal:
  `complete_connect_flow`, `connect.signup_with_invite` (both overloads, stamping
  `verification_method = 'invite'`) and `public.promote_to_connected` (`'admin_promotion'`). And
  of the 14 live profiles, **not one came from the Connect flow**: 11 are `invite`, 1
  `admin_manual`, 1 `admin_promotion`, 1 null. All 14 read `verified`.

  So "verified" means **"has a Connected profile, by one of three paths, none of which has a
  review step"**. Copy written to "went through Connect" would be wrong for **every account we
  currently have**. Write it to the thing that is true — *the person reached Connected tier* —
  and still never imply review. The original warning survives its own bad reasoning: do not write
  copy that implies a human checked them.

  On `'pending'`: vestigial in the data (0 of 14), **not** vestigial in the schema. The column
  default stands, and ev-accounts flag `upsertConnectedProfile` as able to reach it. See §12.4c —
  that call actually writes *our* table, which has no such column, so their hazard and ours are
  different hazards behind the same guard.
- The flow is `POST /api/connect/step` (display name, legal name, region, home address) then
  `POST /api/connect/complete`. Legal name and raw address are sealed into `id_vault`. It is a real
  identity step, not a checkbox — which is the point, and also the drop-off risk.

So case 3 of §5.4 — the person with no account, the case this design exists for — is **two
bounces, not one**: sign up, then complete Connect, then the grant succeeds.

🔴 **The invite is not consumed until the grant succeeds.** It must survive both bounces, so
`claimed_at` is written at the end, never at the click. A code burned on arrival and then stranded
in the Connect flow is an invitation that cannot be retried and a volunteer who cannot get in. The
invite's `expires_at` should be generous enough that finishing the Connect flow the next morning
still works.

The state the person sees must say which step they are on and why, in their terms — "one more step
before you can post in the Volunteer forum" — never `TIER_INELIGIBLE`.

One piece of good news for the first case we will test: the account that prompted all of this
(`a81d57ed…`) already reads `verification_status = 'verified'`, so the grant will work the moment
it is visible in the admin UI.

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

🔴 **Step 2 refuses anyone who is not yet Connected, and that is deliberate** (§11.1).
`volunteer.required_tier` is `connected`, and `grant_role` enforces it as a
`connect.connected_profiles` row with `verification_status = 'verified'`. 20 of the 34 live
accounts have no connected profile at all, so this is the common case for a new person, not an
edge. The endpoint must therefore answer **"not yet Connected"** as its own distinct outcome,
returning the invite unconsumed — see §5.4a.

Failure cases that must each have their own message, because they are each a different thing the
person can do something about: already claimed, expired, revoked, you are already a member,
**the group is full** — the 6000 cap and `trg_enforce_slice_cap` apply to an invited member like
anyone else, and `slice_full` must not surface as a generic error — and **not yet Connected**,
which is the only one of the six that is nobody's fault, is expected rather than exceptional, and
is a step forward rather than a refusal. Its copy should read that way.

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

- **`mod_action`** derives the slice from the content it is acting on, then requires
  `is_moderator(that_slice)`. A moderator of group A acting on content in group B is `forbidden`.
  🔴 It takes `(p_content_id, p_content_type)` and handles replies as well as posts (§3), so this
  is **two lookups, not one**: a post carries `slice_id` directly, a reply reaches it only through
  its parent post. Scoping posts and forgetting replies ships a moderator who can delete the
  comment but not the answer to it.
- **`suspend` stays platform-only.** It sets `account_standing` across the whole platform; it is
  not a group act and a group moderator must not reach it. It keeps requiring the no-argument
  `is_moderator()`.
- **`get_mod_queue`** returns flagged content only from slices the caller moderates. A platform
  moderator sees everything, as now.
- `remove`, `dismiss` and `warn` are available to a group moderator within their group.
- Removing a **member** from a group is a group act, available to its moderators, and **in scope
  for this phase** (§11.4). A moderator cannot remove another moderator of the same group, and
  nobody can remove a platform moderator.

  🔴 For Volunteer, removing a member means **revoking the platform grant**. Deleting the
  `slice_members` row alone is actively undone: `assignVolunteerIfEligible` sees a live grant and
  no membership, and **puts them straight back** on their next page load. It is the exact mirror of
  the failure in §1 that started this whole piece of work. So removal needs the redeem endpoint to
  grow a second verb (§8). Building the button without it produces a control that appears to work,
  silently does not, and un-removes the person within minutes.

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

**Appointment is in scope for this build, and it is not optional.** If appointing the first
Volunteer group moderator still takes a developer and a SQL statement, goal 1 is not met and this
document's opening sentence is still true when we finish. So:

- `civic_spaces.appoint_moderator(p_user_id text, p_slice_id uuid)` — SECURITY DEFINER, enforcing
  §5.8's three rules: platform moderators may appoint anywhere, a group moderator may appoint only
  within their own group, and `p_slice_id IS NULL` (platform) requires the caller to be a platform
  moderator.
- `civic_spaces.remove_moderator(p_user_id text, p_slice_id uuid)` — the same rules, plus nobody
  may remove a platform moderator except another platform moderator.
- A surface in the group's own UI, not an admin panel. It uses this repo's existing
  `MemberDirectory` / `useMemberSearch` rather than the accounts admin search, which sidesteps the
  NULL-`display_name` defect in §3 entirely.
- The irreversibility warning §5.8 implies is shown **at the moment of appointment**, in the
  confirm step, not in a tooltip.

### 5.9 Which slices this applies to

🔴 **An allowlist, never a denylist.** `INVITABLE_SLICE_TYPES` is `['volunteer']` today, and a
type added later is outside it until somebody deliberately adds it. A denylist ("everything except
the five assigned types") publishes invites on a future private type on the day it is created —
which is exactly the D-28 reasoning behind `PUBLIC_SLICE_TYPES` in `writeAccess.ts`. An earlier
draft of §5.3 said "refuses the five assigned types"; that was the wrong default and is corrected
above.

Follow the existing pattern completely: a TS constant in `writeAccess.ts` and a literal array in
the SQL, **pinned against each other by a guard** the way `check:write-access` pins
`PUBLIC_SLICE_TYPES`. Two copies that can silently disagree are worse than one.

The five assigned civic types never qualify. You are placed in those by where you live; there is
nobody whose group it is to run.

⚠️ **The discriminator is `slice_type` today, and that is a known temporary.** §6.6 says
member-created communities will not be a seventh slice type, so when they arrive, "is this a
group?" will need to be a property of the slice rather than its type. Nothing in this design is
built on `slice_type` except this one allowlist check and the redemption branch in §5.5, both of
which are a few lines. The communities project introduces the discriminator; this one does not
pre-build it, and does not pretend `slice_type` is the permanent answer.

### 5.10 What gets written down

Invites audit themselves: `created_by`, `created_at`, `claimed_by`, `claimed_at`, `revoked_at` on
the row. Nothing more is needed there.

**Appointments do not, and they are the act most worth a trail** — §9.3 says appointment is
irreversible from below, which makes "who made this person a moderator, and when" the question
somebody will eventually ask. `civic_spaces.action_log` is the natural home and cannot take it as
it stands: `action` is CHECKed to `remove/dismiss/warn/suspend` and `target_type` to
`post/reply/user` (§3). Widen both — `appoint` / `unappoint`, target type `moderator` — in the
same migration, and write the row from inside `appoint_moderator`.

Do **not** reuse `granted_by` on the `moderators` row as the audit trail. It records the current
state, so it is overwritten on re-appointment and lost entirely on removal.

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
9. 🔴 **Verify the sign-*up* return path against production before building §5.4 case 3.**
   `LIVE_LOGIN_URL` in `src/lib/auth.ts` is
   `accounts.empowered.vote/login?redirect=https://civicspaces.empowered.vote` — path-less, which
   is why the stash exists. §5.4 case 3 assumes a brand-new sign-up finishes back on the
   civicspaces origin, where the stash lives. **That is an assumption, not a measurement.** If a
   fresh sign-up lands on `app.empowered.vote` instead, the stash is never replayed and the single
   case this design was chosen for is the one case that silently fails. Measure it first; if it
   needs fixing, it is a *second* ask of ev-accounts and §8 is incomplete.
10. **Light and dark, desktop and mobile**, for every new surface.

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

🔴 **Items 1 and 2 are a PR, not a request** (answer §11.2). We write both verbs in their repo and
open the pull request; what we are asking for is review and a merge. Everything below item 2 is
still an ask.

1. `POST /api/civic-spaces/invites/redeem` (§5.5) — the one piece that cannot live here, because
   granting a platform role is theirs. **We write it.**
2. **A removal verb beside it** (§5.7, answer §11.4) — revoking the `volunteer` grant for a member
   a group moderator removes. Without it the remove button un-removes people. **We write it.**
3. Agreement that `assignVolunteerIfEligible`'s contract is stable, since this design depends on
   it rather than working around it.
4. Possibly a sign-up return-path change (§6.9), pending measurement.
5. Two defects we found and are not fixing (§3), one of which we have since traced to a root cause.

We are **not** asking them to lower `volunteer.required_tier`. Chris's answer to §11.1 settles
that the tier gate is correct and the invite flow absorbs it.

---

## 9. Known weaknesses, stated on purpose

**9.1 We are not using `resource_id`, and it is the closest thing the platform has to this.**
There is a real cost to that: EV now has two ways to scope an authority, and someone will
eventually ask why. The answer is in §4 — the mechanism fits, the surroundings do not — and it
should be revisited if ev-accounts ever adds a foreign key and a database-side role read.

**9.2 Removal depends on ev-accounts in a way adding does not** (§5.7, §11.4). Both now go through
their endpoint, so this is no longer an asymmetry in the product — but it is one in the
*dependency*: a group moderator's remove button cannot work at all until the second verb exists,
whereas much of the rest of this degrades gracefully. If the ev-accounts PR stalls in review,
removal is the first thing to fall over.

**9.3 Writing the endpoint ourselves trades one risk for a smaller one, not for none** (§11.2).
Build time stops being the risk; review time replaces it, and so does the chance that ev-accounts
wants the route shaped differently from §5.5. That is a reason to open the PR early and keep the
contract — not the implementation — as the thing we defend.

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
- **How the invitation is delivered.** There is deliberately no recipient or email column on
  `slice_invites`: the moderator copies a link and sends it however they already talk to that
  person. This repo has no mail infrastructure and this design does not add any.

---

## 11. Answered by Chris, 2026-12-10

A builder read this document cold before it was handed over. Most of what came back is settled
above; four things were Chris's. Three are answered and folded into the design. One is open.

**11.1 Must a volunteer be a verified Connected account? — YES.** Chris's rule for the tiers, which
is the reasoning and not just the ruling:

> *Inform accounts don't need authentication because the information flows one way. Connected
> accounts can vote and interact with others — if they're posting in our Volunteer forum, they're
> at least a Connected account. Empowered accounts are for civic leaders; there we replace privacy
> with transparency.*

So `volunteer.required_tier` **stays `connected`**, we do not ask ev-accounts to lower it, and the
invite flow absorbs the Connect step. See §5.4a — this is the largest consequence of any answer
here, because it turns one bounce into two.

**11.2 Who writes the redeem endpoint? — WE DO.** Chris, 2026-12-10: *"write it and send them the
PR."* Both verbs (§8.1 and §8.2) are written here, against ev-accounts' own conventions, and sent
to that team as a pull request for review and merge. We are asking them for review time, not for
build time.

This is the answer that de-risks the project. The precedent being avoided is in CLAUDE.md:
`VITE_PLACE_RESOLVE_URL` has gated a fully-written address path since Phase 17, waiting on an
ev-accounts endpoint that was specified and never built. Specifying is the slow path; a PR is not.

Two things follow for the builder:

- **The ev-accounts work is a dependency of this phase, not a parallel track.** It is planned,
  written and opened as a PR *first* — before the frontend work that calls it — so that review
  time there overlaps with build time here rather than following it.
- **Nothing in Civic Spaces ships to production until that PR is merged and deployed.** A written
  endpoint is not a live one. The invite UI is behind a flag, or behind the endpoint's presence,
  until it answers.

🔴 **It is their repo and their call.** We write the PR; they own whether it merges, and they may
want it shaped differently. The design must not assume the route lands exactly as drafted — §5.5's
contract is the thing to defend in review, not its spelling.

**11.3 May a group moderator mint Volunteer invites? — YES.** Accepted as written in §5.8. The
mitigating fact is recorded here so it can be re-checked if it ever stops being true: the platform
`volunteer` role confers nothing but Volunteer group membership. The only
`checkRole(…, 'volunteer', …)` in the entire ev-accounts backend is the slice assigner, and no
route or frontend gates on it. 🔴 If anything else is ever keyed off `volunteer`, this answer must
be revisited — a group moderator would then be minting a wider authority than the group.

**11.4 Is member removal in this phase? — YES, this phase.** §5.7 and §9.2 are updated. This adds a
second ask of ev-accounts (revoking the grant), which §8 now carries.

---

## 12. Direction change, 2026-12-10 — invites are in-product, not links

🔴 **This section supersedes §5.3, §5.4, §5.4a and §5.5 wherever they disagree with it.** Those
sections are left in place because the reasoning in them is still the record of how we got here,
but the invite is no longer a link that survives sign-up. The doc has not yet been rewritten
around this; read §12 first and treat the earlier sections as history.

### 12.1 What changed, and why

Mid-review, Chris asked the question this design had not asked: *does a new person need a referral
code to create an account at all?* They do, in practice — see §12.2. That led straight into
account creation, the Connect tier, and the invite network, which is a larger and more
consequential piece of work than this one.

> *"We need to spend some time with referral codes and letting people in — the way to solve this
> shouldn't be to rush it. There are real repercussions to connecting your account that I want to
> make sure aren't glossed over."* — Chris, 2026-12-10

So the scope narrows, deliberately:

- **Getting an account, and becoming Connected, is not this project.** It stays where it is: you
  need a code, and the Connect process goes through login. That work gets its own design.
- **This project starts from a person who is already Connected.** A group moderator invites
  someone who has an account; the invite does not create one, does not imply one, and cannot be
  used by someone who does not have one.

This reverses the approach chosen at the start of the conversation (approach 3, invite links that
survive sign-up) in favour of what §4 recorded as approach B. The reason B was rejected then was
that it *"leaves you on email-them-and-wait-then-add-them for most new volunteers."* That
objection was answered by narrowing the problem rather than by solving it: adding a person who
already has an account is now a two-click job for a moderator instead of a developer and a SQL
statement, which was the original complaint in §1. Onboarding someone who has no account at all is
a different problem, and it is being deferred on purpose rather than absorbed.

### 12.2 What we found about account creation (recorded, not acted on)

Kept here so the referral-code work does not start from scratch. **None of this is in scope.**

- The sign-up **form** requires an invite code — `app/src/pages/SignupPage.tsx:192`, beside the
  copy *"During Alpha, your identity is verified through our invite network — one person, one
  voice."*
- The **API** does not: `backend/src/routes/auth.ts:101` has `invite_code` as `.optional()`, and
  without it creates an Inform account. The gate is the form, not the endpoint. These two
  disagreeing is worth someone's attention in its own right.
- An invite code **plus a legal name** creates the Connected profile atomically at sign-up
  (`auth.ts:338`). So the referral code is already the route to Connected.
- Referral codes unlock at **XP level 2** (`backend/src/routes/xp.ts:85`), with a cap of 5
  unclaimed held at once and 10 sends per day.
- Live on 2026-12-10: **30 codes minted, 19 claimed, 5 unclaimed and unexpired.**
- There is a redesigned sign-up flow behind a flag (`backend/src/routes/signupRedesign.ts`), which
  any future work here has to reckon with.

🔴 **The collision this avoids.** §11.3 allows group moderators to mint Volunteer invites, and
recorded that as safe *because the `volunteer` role confers nothing but group membership*. Had the
invite carried a referral code, that would have stopped being true: a group moderator would have
been handing out alpha access to the platform, which is a far wider authority than their group.
Narrowing the scope removes that escalation rather than mitigating it.

### 12.3 The invite, as it now works

An invite is a **record and a notification**, not a URL and not a code.

1. A group moderator finds the person — by **member search**, or from their **friends list**
   (§12.4).
2. The moderator invites them to the group. This writes a pending invite row.
3. The person receives a **notification**. Nothing has happened to their account yet.
4. They **accept** (or decline). Acceptance is what causes membership.

**The precedent is already in the schema and should be followed rather than re-invented.**
`civic_spaces.notifications.event_type` is constrained to
`('reply', 'friend_request', 'friend_accepted', 'warn')`, and `friendships` carries a `status`
column: a pending request that becomes real only when the other person accepts is a shape this
app already implements, with UI for it. A group invite is the same shape with a different subject.
Expect to add `group_invite` — and probably `group_invite_accepted` — to that check constraint,
and to model the invite row on `friendships` rather than on an invite-code table.

**What this deletes from the earlier design:** the invite code and its charset, the
`cs_pending_invite` cross-login stash, the whole of §5.4's three sign-up cases, the
"not yet Connected" redemption outcome, and the public link that anyone holding it could use.
🔴 It also deletes an entire class of risk — a forwarded link, a link in a screenshot, a link that
outlives the person's reason for having it. An invite that names its recipient cannot be
forwarded.

**What survives unchanged:** the ev-accounts endpoint work (§5.5, §8, §11.2). Accepting an invite
to a Volunteer-type slice still has to grant the platform `volunteer` role, and that is still
theirs to do and ours to write. What changes is the caller and the trigger, not the contract — the
route is better named for *accepting* than for *redeeming*. The removal verb is untouched.

**The Connect check moves from the end to the beginning.** It stops being a failure mode at
redemption and becomes a precondition on who can be invited at all: a moderator can only invite
someone who is already Connected, so the question is answered while choosing the person, not
after they have been asked. This is strictly kinder — nobody is invited into something they
cannot accept.

### 12.4 Looking the person up — and why this half is blocked today

Both lookups Chris named already exist in this repo:

- `useMemberSearch(term, crossSlice, sliceId)` — with `crossSlice: true` it searches **all**
  connected profiles by display name, which is the platform-wide lookup an inviting moderator
  needs. `useMemberDirectory(sliceId)` is slice-scoped and is **not** the right one: a Volunteer
  moderator browsing the Volunteer directory sees only people already in the group.
- `useFriends` / `FriendsList.tsx` for the friends-list route.

🔴 **But the directory they read is wrong in both directions, and this must be fixed before a
moderator is pointed at it.** `civic_spaces.connected_profiles` is a **separate physical table**
from `connect.connected_profiles` — not a view, not a foreign table — and the two have diverged:

| | count |
|---|---|
| `connect.connected_profiles` (the platform's truth) | 14 |
| `civic_spaces.connected_profiles` (what the directory searches) | 11 |
| Real Connected accounts **missing** from the directory | **7** |
| Rows in the directory that are **not** Connected accounts | **4** |

The four extras are `fake-author-0000-…-00000000000{2,3,4,5}` — *MonroeNeighbor*,
*CivicParticipant*, *LocalActivist*, *District7Resident* — all carrying `tier: 'connected'`. These
are the same demo personas as the 2026-11-04 incident recorded in CLAUDE.md, where 9 of 11
anon-visible posts in `federal:US` were seeded content. They were hidden from the public feed;
they are still in the directory.

So today a moderator told to "look them up and invite them" would be able to **invite four people
who do not exist**, and would be **unable to find seven who do**. Whatever the sync mechanism is
meant to be, it is not running, and no guard watches it. 🔴 This is a prerequisite of §12.3, not a
polish item: the invite flow's first step is a lookup, and the lookup is currently unreliable in
the one way that matters.

**12.4a What `civic_spaces.connected_profiles` is — ANSWERED 2026-12-10, by reading the code
rather than by asking.** It is a **lazily-populated cache, written only by us, only on
assignment.** `upsertConnectedProfile` (`ev-accounts`
`backend/src/civic_spaces/services/sliceAssigner.ts:183`) does an
`INSERT … ON CONFLICT (user_id) DO UPDATE` against an **unqualified** `connected_profiles`, and
that connection pins `search_path TO civic_spaces, public`
(`backend/src/civic_spaces/config/database.ts:58`). So the write lands in **our** table, and it
fires from `POST /api/civic-spaces/assign` — which this app calls on every page load.

🔴 **Therefore the directory is "everyone who has ever opened Civic Spaces", not "everyone who is
Connected"** — and for an invite flow that is exactly backwards. The people a moderator most wants
to invite are the ones who have never been here, and they are precisely the rows that do not
exist. The seven missing accounts are not a broken sync; they are the mechanism working as built.
Nothing is going to backfill them, because nothing can: the row is created by the person's own
visit.

This is now a design input, not a defect to hand off. The invite flow cannot source its "who can I
invite?" list from this table. It needs a lookup against the platform's own Connected accounts,
which means an ev-accounts endpoint or an RPC — **a new ask, and the one thing §12 adds to §8.**

**12.4b The demo personas stay a problem, and now we know why they read as Connected.** See 12.4c
— it is the same cause. Inviting one is a visible failure, and they are reachable by
`useMemberSearch` today.

🔴 **12.4c The directory's `tier` column cannot be used as the Connect check. It is a default, not
a fact.** `civic_spaces.connected_profiles` has **no `verification_status` column at all**, and
`tier` is `DEFAULT 'connected'`. `upsertConnectedProfile` inserts without naming `tier`. So every
row in this table reads `connected` whatever the person's real platform tier is, and the four
`fake-author-…` rows read `connected` for the same reason — not because anyone decided they were.

The guard that keeps this honest today is a **403 to an Inform caller in
`POST /api/civic-spaces/assign`, above that line**. It is load-bearing in a way its comment does
not say, and ev-accounts flagged the same guard in their reply for a related reason — though they
aimed the warning at `connect.connected_profiles`, which is a different table with a different
hazard (see the reply note). If that guard is ever removed, the first Inform caller appears in
this directory marked Connected, and an invite flow that trusted `tier` would then invite someone
who cannot hold the `volunteer` role.

**So the Connect check belongs on the platform's side, at invite time, through the same endpoint
that does the lookup.** Not on a local column that is a default.

### 12.5 What is still open

- The doc needs rewriting around §12 rather than appending to it. Deferred deliberately: the
  shape is agreed, the prose is not urgent, and §12 is enough to plan from.
- §12.4a, and with it the directory fix, which is now on the critical path.
- The referral-code and account-creation work, as its own design (§12.1).
- Everything in §5.6 through §5.10 — moderators, scoping, appointment, which slices — is
  **unaffected** by this change and still stands as written.

---

## 13. The lookup is unblocked — ev-accounts' reply 2, 2026-12-10

🔴 **This section supersedes §12.4 and the lookup half of §8.** §12.4 recorded the lookup as
blocked and called it "the one thing §12 adds to §8". It is not blocked, the new ask is withdrawn,
and §12.4c's conclusion survives for a reason stronger than the one written there.

Source: `docs/ACCOUNTS-REPLY-2-civic-spaces-directory-and-the-search-you-already-have-2026-12-10.md`
(theirs) and `docs/ACCOUNTS-NOTE-3-the-rpc-shape-and-what-tier-turned-out-to-be-2026-12-10.md`
(our answer, with the measurements behind this section).

### 13.1 There is no new endpoint. The search already exists; it reads the wrong table.

ev-accounts' substantive answer to §12.4 is that we asked them to build something we ship.
`MemberDirectory.tsx:156` renders a cross-slice checkbox; `useMemberSearch` with `crossSlice: true`
is already a platform-wide people-search by pseudonym, two-character minimum, capped at 50,
returning `user_id, display_name, avatar_url, tier` — no email, no legal name. That is the field
list §12 would have asked for.

**So the lookup is not a new privacy surface.** The surface exists, it is ours, and its shape is
right. The only thing wrong with it is its source — our 11-row cache, which finds 7 of the 14 real
Connected accounts and 4 people who do not exist.

**The agreed fix, theirs to write:**

```sql
connect.search_connected_members(p_term text, p_limit int DEFAULT 50)
  RETURNS TABLE (user_id uuid, display_name text)
  SECURITY DEFINER
```

reading `connect.connected_profiles`, filtering `account_standing = 'active'`, requiring
`length(p_term) >= 2`, `EXECUTE` to `authenticated`. **No new grant to `civic_spaces_app`** — the
wall stays exactly where it is.

**Our half is one branch.** `useMemberSearch`'s `crossSlice` branch changes `.from(...)` to
`.rpc(...)` and nothing else moves. The slice-scoped branch stays on our cache, because inside a
slice the cache is correct by construction: the row is written by the same call that creates the
membership.

🔴 **Be clear what this changes: more people become visible, not fewer.** The search returns 7
real accounts today and 14 afterwards. That is the feature working, and Chris has ruled on the
audience (13.3).

**Two conditions we put on that function (our note 3 §2), both measured:**

- `anon` holds `USAGE` on `connect`, and `connect` is in `pgrst.db_schemas`. A `SECURITY DEFINER`
  function there is **anon-callable the moment it is created** — the same landmine as our own
  `CLAUDE.md` rule. The revoke belongs beside the `CREATE FUNCTION`. Two functions in `connect`
  already sit anon-executable from that default, so it is live in that schema.
- It would be the **first function in `connect` that `authenticated` can execute**. All 44 others
  are shut to it. A new surface, not a widened one.

**Why a function and not a view, confirmed rather than assumed:** RLS on
`connect.connected_profiles` is a single policy — `owner select`, `auth.uid() = user_id` — and
`connect.connected_profiles_public` is `security_invoker = on`, so it inherits it. A member can
read their own row and nothing else, by either name. The DEFINER function is the only route, which
means **the function is the entire access control for this search.**

### 13.2 §12.4b — ANSWERED. The personas are findable today, in exactly one surface.

Measured on production: `civic_spaces.connected_profiles` holds 11 rows, all `tier = 'connected'`,
all `account_standing = 'active'`; four are `fake-author-0000-…-00000000000{2,3,4,5}`. Tick the
cross-slice box, type `civic`, and *CivicParticipant* comes back beside real members.

**But the four hold no `slice_members` row at all** (`0 rows`, verified). Both slice-scoped paths
start from `slice_members` and filter profiles by that id list, so neither
`useMemberDirectory` nor the non-`crossSlice` branch can return a persona. ev-accounts expected a
second surface; there is none. **Adopting the RPC closes this defect completely for member search,
the same day**, because the RPC reads `connect` and they are not there.

Three things still follow, in this order, none urgent once the RPC lands:

1. **The RPC** (theirs) — closes the live defect.
2. **A UUID-shape filter on the directory** (ours, proposed, not approved). The rule that catches
   a persona is shape, not a list of four ids — the same allowlist-on-shape as `check:anon-read`
   3d. It catches the fifth persona nobody has created yet.
3. **The row cleanup** (theirs, offered: "say the word"). Chris's call. Flag: those ids are
   referenced by content in our schema, so the row-count control wants to be on our side too.

### 13.3 Chris's rulings, 2026-12-10 — who may search

🔴 **The lookup stays open to every Connected account. The grant gates the invite and the removal,
not the lookup.** §8 and §12.4a proposed gating a lookup behind a moderator grant; that is
**withdrawn**.

The reasoning, which we accept: the RLS policy on `civic_spaces.connected_profiles` is
`FOR SELECT TO authenticated USING (true)` — every signed-in account can already read every row.
A moderator-gated endpoint would have stood beside an ungated one doing the same job. That is
theatre, not a control. The pseudonym is public by design, the directory exists so members can
find each other, and granting `volunteer` is the act with consequences.

**Suspension filtering is theirs**, and not as a courtesy: we cannot do it correctly from our
table. Of our three standing-ish columns, `account_standing` is refreshed on every assign,
`is_suspended` has never been written by anything, and `tier` likewise. **Stop reading
`is_suspended`.** "Already a member" stays ours — they do not know our slices.

### 13.4 🔴 `tier` is not a stale copy. It has no upstream.

§12.4c concluded the Connect check must not read `tier`, because it is a default rather than a
fact. That conclusion holds, and the reason is stronger than written.

`tier` exists in exactly two places in the whole database and **both are ours** —
`civic_spaces.connected_profiles.tier` and `public.connected_profiles.tier`, the view over it.
`connect.connected_profiles` **has no `tier` column** (`42703`). On the platform side `tier` is
*derived*, at `profileService.ts:190`, from the presence of an active `empower.empowered_profiles`
row.

So our column is a stored copy of a value that is never stored. `upsertConnectedProfile` names
`user_id`, `display_name` and `account_standing` and nothing else, in the INSERT and in the
`ON CONFLICT DO UPDATE` alike — so `tier` is a value **nothing has ever written on purpose**.

Consequence for this design: **the eligibility check at invite time cannot be local, in any
form.** It is not that our copy is stale — there is nothing to refresh it from. It belongs on the
platform side, at invite time, in the same call that does the lookup.

Consequence beyond this design, recorded here because it was found here:
`MemberDirectory.tsx:40` renders an `EmpoweredBadge` on `tier === 'empowered'`, which cannot fire
for anyone under the current writer. It is not wrong today only because
`empower.empowered_profiles` holds 0 active rows. And it settles the open question in
`AccountsExplainer.tsx`'s header, which recorded two disagreeing tier models and told us to raise
it with ev-accounts rather than pick one here: `profileService.ts:190` *is* the primer's
"presence of a child record IS the tier". **Ours is the other model, and it exists nowhere else.**
That decision belongs with the display-name question, not beside an invite flow.

### 13.5 What this leaves open

- The RPC's shape is agreed and ev-accounts write it on our word. Given.
- **The persona row cleanup is Chris's call** (13.2) — their offer, their migration.
- `tier`: keep it and write it on assign, or drop it. Nobody's decision yet; it goes with the
  names work, not here.
- §12.5's other items stand unchanged. §5.6–§5.10 remain unaffected.
