# Phase 20 — Communities

**Status:** design, awaiting approval. Nothing here is built.
**Date:** 2026-12-27
**Decided with:** Chris, in session 2026-12-27.

> This is the agreed design, not a GSD research doc. The `20-MM-PLAN.md` files come after
> approval. Where this doc says "the builder decides", it means exactly that.

---

## 1. Intent, and why now

A **community** is a member-led private space that borrows the slice machinery — its own feed,
posts, replies, and later a calendar — but is joined **by invitation** rather than by where you
live. Communities let groups coordinate inside Empowered Vote: EV's own volunteers, Braver
Angels' chapters, and eventually a PTA for one elementary school class.

Today there is no such concept. `volunteer` is a single hardcoded slice type with exactly one
row (`geoid = 'VOLUNTEER'`, 6 members) and one hardcoded tab, referenced **132 times across 31
files** in `src/`. The second community cannot be added without generalising it.

The trigger is a second real community — **Braver Angels** — plus a calendar that both of them
want. The calendar is deliberately **deferred to Phase 21** so that it is built once, against
communities, rather than against the volunteer tab and ported afterwards.

Chris's framing, in his words: these are *"member led communities that leverage our Connected
Accounts infrastructure to join social groups"*, and *"a community needs moderators to invite
(and moderate) their space to ensure it aligns with our aim for Shared Solutions."*

## 2. Goals

1. A community is a first-class row, not a hardcoded tab. Adding the third one is data entry.
2. **EV Volunteer Team** and **Braver Angels** are the same kind of thing on screen and in code.
3. Each community has its **own** moderators. A Braver Angels moderator has no standing in EV
   Volunteers and none platform-wide.
4. Only members can see a community's content. A non-member cannot read its posts, and a
   signed-out visitor cannot reach it at all.
5. The design survives **thousands** of communities.
6. Rename "Volunteer team" to **"EV Volunteer Team"**, as a row value rather than six strings.

## 3. Non-goals (this phase)

- **The calendar.** Phase 21, built against communities.
- **Email invitations to people without an account.** This app sends no email — nothing in `src`
  touches a mail service. That needs ev-accounts and is its own increment (20-04).
- **Community-level public visibility.** Chris chose member-level display only, for now; see
  §7.5. A community is private, full stop, and `PUBLIC_SLICE_TYPES` does not gain `community`.
- **Self-serve community creation.** Communities are created by EV for now. "Member-led" is the
  destination, not this phase.
- **Giving community moderators the platform Moderation Queue.** See §7.4.

## 4. Anti-goals — things that would make this a failure even if it shipped

- **A client-writable `slice_members`.** The table's own comment says it outright: *"Do not
  'complete' this table by adding a write policy: that absence is the gate."* If accepting an
  invite becomes an INSERT policy, anyone can add themselves to any community, including
  Volunteer. Verified 2026-12-27: `slice_members` carries exactly one policy,
  `slice_members_select_own`.
- **A second copy of the forum.** If communities grow their own posts/replies/notifications
  tables, every guarded mechanism in this schema exists twice and the guards cover one copy.
- **Membership leaking the group.** If a private community's roster becomes publicly readable,
  the PTA case discloses a list of parents at a named school. See §7.5.
- **Breaking the volunteer slice.** ev-accounts resolves it by
  `findActiveSliceForGeoid('volunteer', 'VOLUNTEER')`. Change that row's `slice_type` and the
  engine silently creates a **second** volunteer slice rather than erroring.

## 5. Constraints discovered (all verified 2026-12-27)

| # | Constraint | Where |
|---|---|---|
| C1 | `slice_members` has no INSERT policy, by design. Writes come from the ev-accounts engine on `civic_spaces_app`. | `20260327000002_rls.sql`, table comment in `20261213000000` |
| C2 | Membership is readable only by its owner — one policy, `user_id = current_user_id()`. A roster needs a DEFINER RPC. | `pg_policy`, queried live |
| C3 | `posts_select_slice_member` already gates reads on slice membership, so a community's feed is members-only the moment the membership row exists. Nothing new is needed for goal 4. | `20260327000002_rls.sql:67` |
| C4 | Volunteer membership comes from an ev-accounts **role grant** (`feature_scope: 'volunteer'`, `jurisdiction_geoid: null`) and is **removed on revocation**. | `ev-accounts backend/src/civic_spaces/services/sliceAssigner.ts:316` |
| C5 | Any new SECURITY DEFINER function in `civic_spaces` is **anon-callable the moment it is created** (PUBLIC gets EXECUTE by default, and `anon` resolves the schema). `check:anon-read` asserts the anon-executable DEFINER set is exactly the four public RPCs. | CLAUDE.md; `20261030000100` |
| C6 | `TabKey` is a closed union of six string literals, 44 references across 6 files. | `src/types/database.ts:3` |
| C7 | `PUBLIC_SLICE_TYPES` and `SPLITTABLE_SLICE_TYPES` are two deliberately duplicated lists, pinned against a SQL literal by `check:write-access` 63. Neither may gain `community`. | `src/lib/writeAccess.ts:95,120` |
| C8 | `check:write-access` **82** enumerates every `connected_profiles` reader in `src/hooks` and fails on a file it has not been told about. New hooks that read profiles must be added to it. | CLAUDE.md |
| C9 | This app sends no email. | grep of `src/`, `package.json` |
| C10 | 🔴 **A community-only member is stranded.** `showFeedForMember` requires `hasJurisdiction \|\| slices['unified']`, and `hasJurisdiction` is `!!slices['federal']`. `useEnsureSlices` bails when `hasAnySlices` is true. So someone whose first and only membership is a community has slices, never calls `/assign`, gets no federal or unified row, and lands on `<LocationPrompt />` — their community included. | `AppShell.tsx:1640`, `useAllSlices.ts:62`, `useEnsureSlices.ts:53`; all read 2026-12-27 |
| C11 | 🔴 **The engine reconciles the volunteer roster on EVERY `/assign` run.** `assignVolunteerIfEligible` DELETEs the membership when the role is absent and re-inserts it when present. An invite into EV Volunteers, or a removal from it, is silently undone on the invitee's next assign — no error anywhere. Confirmed safe for `slice_type = 'community'`: `removeMembershipByType` is scoped by type. | `ev-accounts routes/assignment.ts:57`, `services/sliceAssigner.ts:311-330` |

## 6. Approaches considered

### A. A communities layer on top of the slice machinery — **CHOSEN**

A `communities` table whose row points at a `slices` row. Everything the forum does already keys
on `slice_id` — posts, replies, threads, notifications, flags, the moderation queue, the
suspension gate, realtime — so a community's forum works on day one with no second copy of any
of it. The UI stops reading `slice_type` and reads `communities` instead.

**EV Volunteers keeps `slice_type = 'volunteer'`** (see C4 and the anti-goal). Braver Angels and
every later community use a new `slice_type = 'community'`. Both render identically because the
UI reads the `communities` row, not the type.

Trades: `geoid` holds a slug for something that is not a place, stretching the vocabulary; and
`TabKey` stops being a closed union. The second is mostly a benefit — `tsc -b` enumerates every
site that assumed a fixed set, which is a better inventory than a grep.

### B. A separate communities domain — rejected

Its own membership, posts, replies and notifications tables. Clean names, no geoid abuse.
Rejected because it duplicates the 21 RLS policies that call `current_user_id()`, the suspension
gate's 13 restrictive policies, the write-refusal latch and the anon-read guards — and the
guards would cover only the original. Two mechanisms that must agree forever, with nothing
checking that they do.

### C. Leave volunteer alone and add communities beside it — rejected

Lowest risk this week. Rejected because EV Volunteers would be the one community that is not a
community, every later change would be made twice, and the rename would stay six hardcoded
strings. The 132 volunteer references do not go away; they stop being the only ones.

**Chris picked A.**

## 7. The design

### 7.1 Data model

```
civic_spaces.communities
  id          uuid PK
  slice_id    uuid NOT NULL UNIQUE REFERENCES civic_spaces.slices(id)
  slug        text NOT NULL UNIQUE        -- 'ev-volunteers', 'braver-angels'
  name        text NOT NULL               -- 'EV Volunteer Team', 'Braver Angels'
  tagline     text
  description text
  icon_url    text NULL                   -- NULL until an asset is licensed (see 7.7)
  allow_member_display boolean NOT NULL DEFAULT false
  created_by  text NOT NULL
  created_at  timestamptz NOT NULL DEFAULT now()

civic_spaces.community_moderators
  community_id uuid NOT NULL REFERENCES civic_spaces.communities(id) ON DELETE CASCADE
  user_id      text NOT NULL
  can_invite   boolean NOT NULL DEFAULT true
  granted_by   text NOT NULL
  granted_at   timestamptz NOT NULL DEFAULT now()
  PRIMARY KEY (community_id, user_id)

civic_spaces.community_invites        -- 20-02
  id           uuid PK
  community_id uuid NOT NULL REFERENCES civic_spaces.communities(id) ON DELETE CASCADE
  invited_by   text NOT NULL
  invitee_id   text NULL               -- an existing member, from friends or search
  invitee_email text NULL              -- 20-04 only; NULL until then
  status       text NOT NULL CHECK (status IN ('pending','accepted','declined','revoked'))
  created_at   timestamptz NOT NULL DEFAULT now()
  responded_at timestamptz
  CHECK (invitee_id IS NOT NULL OR invitee_email IS NOT NULL)

civic_spaces.community_member_display -- 20-03
  community_id uuid NOT NULL REFERENCES civic_spaces.communities(id) ON DELETE CASCADE
  user_id      text NOT NULL
  scope        text NOT NULL CHECK (scope IN ('friends','public'))
  PRIMARY KEY (community_id, user_id)
  -- row ABSENT means not displayed. Absence is the default and the safe state.
```

`community_moderators` is **separate from** `civic_spaces.moderators`, which stays the flat
global list feeding the platform Moderation Queue. The two are never joined.

The `slices.slice_type` CHECK gains `'community'`. `PUBLIC_SLICE_TYPES` and
`SPLITTABLE_SLICE_TYPES` do **not** (C7) — a new type is private and unsplittable by default,
which is the behaviour we want.

### 7.2 Membership: invites are the only path, and EV Volunteers moves onto them

**Chris's decision, 2026-12-27:** EV Volunteers uses the new moderator-invite functionality, with
Chris and Candrews as its initial moderators. It is not exempt. That reverses the recommendation
made during review, knowingly and with C11 on the table.

Membership stays in `slice_members`, written only by
**`civic_spaces.accept_community_invite(invite_id uuid)`** — SECURITY DEFINER, validating that
the invite belongs to the caller and is `pending`, then inserting the membership and marking the
invite accepted. Modelled on `split_slice`, which exists for exactly this reason.

🔴 **This makes 20-02 a two-repo increment with a strict order.** C11 means the engine deletes a
volunteer membership whenever the role grant is absent, so an invited volunteer would be removed
on their next `/assign`. The sequence is not negotiable:

1. **ev-accounts first:** stop calling `assignVolunteerIfEligible`. Existing memberships are
   left in place — the call is removed, not inverted. Deploy and confirm.
2. **Then here:** flip that slices row from `slice_type = 'volunteer'` to `'community'`.
   Memberships key on `slice_id`, so all six survive untouched. `geoid` stays `'VOLUNTEER'`;
   renaming it buys nothing and risks the join.

🔴 **Doing those in the other order creates a SECOND volunteer slice.** `findActiveSliceForGeoid`
would find no `('volunteer', 'VOLUNTEER')` row and the engine would make one, then start adding
members to the wrong space, silently.

**Two consequences Chris accepted by choosing this:**

- **Revoking the EV volunteer role no longer removes forum access.** Today that revocation is
  automatic (C4). Afterwards, removal is a moderator action and nothing else. Someone who leaves
  the volunteer programme keeps reading the space until a moderator removes them.
- EV Volunteers and Braver Angels become the same kind of thing for real, which was goal 2.

Leaving is `leave_community(community_id uuid)`; a moderator removing someone is
`remove_community_member(community_id uuid, user_id text)`, authorising against
`community_moderators`. Both DEFINER, both revoked from PUBLIC and anon (C5).

⚠ **Both initial moderators resolve from a username, never from one.** Chris named Candrews as
`chrisandrewsedu`; that is a `connected_profiles.display_name`, and every `civic_spaces` row is
keyed on the **internal UUID**. A moderator row written with the username matches nothing and
grants nothing, silently — the same class of failure as the WorkOS-sub mismatch. Resolve each
id at apply time with a `display_name` lookup against `connected_profiles`, and confirm the
match is exactly one row before writing.

Checked live 2026-12-27: `chrisandrewsedu` resolves to one `connected` profile, is **already a
member** of the volunteer slice, and is **not** in `civic_spaces.moderators` — so granting him
`community_moderators` on EV Volunteers gives him no platform-wide power, which is the
separation §7.4 is for.

🔴 **Neither UUID is recorded in this document or any other file in this repo** — it is public
(§10.3). They live only in the apply step.

Leaving a community is `leave_community(community_id uuid)`, also DEFINER. A moderator removing
someone is `remove_community_member(community_id uuid, user_id text)`, DEFINER, authorising
against `community_moderators`.

Every one of these must **REVOKE EXECUTE FROM PUBLIC, anon** beside its own `CREATE FUNCTION`
(C5), or `check:anon-read` 3a goes red — correctly.

### 7.3 Invites (20-02)

The shape already exists in this schema: `friendships` is a request/accept pair with
`REQ_LOW`/`REQ_HIGH`/`FRIEND`, and `notifications.event_type` already carries `friend_request`
and `friend_accepted`. A community invite is the same shape, so this is a second instance of a
running pattern rather than new ground.

- `notifications.event_type` CHECK gains `community_invite`.
- Invite sources: the member's **friends list**, and member search. Both already exist.
- A moderator with `can_invite` may invite; `can_invite` is what "share the ability" means in
  Chris's original note, except that it is granted per moderator rather than to all members. If
  a community later wants any member to invite, that is a column on `communities`, not a
  redesign.

### 7.4 Moderator powers — option (a), chosen

A community moderator may: **invite**, **remove a member**, and **remove a post in their own
community**. Nothing platform-wide. Flags raised on community content continue to route to the
EV platform Moderation Queue.

Deliberately excluded for now, and why: `mod_action` is SECURITY DEFINER owned by `postgres`,
which holds `BYPASSRLS`, so its body runs with **every policy in this schema skipped**. Adding a
new class of caller to that function deserves its own pass with its own verification. A
community-scoped queue (b) and suspend-from-community (c) are clean follow-ons.

### 7.4a Eligibility, and the roster's names

**Every community member holds a Connected Account** (Chris, 2026-12-27). Connecting an account
collects a real name and a real address, assigns the member's Civic Spaces, and stores both in
the vault — so by the time anyone can accept an invite they already have geographic slices, and
C10's stranded case does not arise on the happy path.

Two riders:

- 🔴 **Process is not a fix.** C10 is still a live defect for any member who reaches an invite
  before `/assign` has ever run. One cheap hardening, my call: `useEnsureSlices` should fire
  when the member has no **geographic** slices, rather than when they have no slices at all.
  Today a community row alone satisfies `hasAnySlices` and suppresses the assign that would
  have placed them.
- The name-and-address-at-connect work is **ev-accounts', not this phase's**, and it touches
  ADR 0007's §3 location floor. Out of scope here; raise it there.

**Roster names follow the existing rule and need nothing new.** Display `username`
unconditionally. The Accounts API already resolves it per tier — Connected to `display_name` (a
pseudonym), Empowered to `candidate_page_slug` (their chosen public identity, under the
`legal_name_public: true` consent given in the empowerment flow). That *is* Chris's
"pseudonyms for Connected, real names for Empowered", already enforced in the Accounts layer.

🔴 **Never read `legal_name` to produce it.** It is never selected in any non-admin route and
displaying it breaks ADR 0007. The `civic_spaces.connected_profiles` mirror exposes only five
columns to `authenticated` anyway — `user_id`, `display_name`, `avatar_url`, `tier`,
`created_at` — so the roster RPC returns `display_name` and `tier` and the tier distinction
falls out for free.

### 7.5 Visibility — member-level display, plus an inward roster setting

Chris's decision: reading (i), not (ii).

- A community is **private**. Its existence and content are members-only.
- A **member** may choose to show their membership on their profile, scoped `friends` or
  `public`. Default is **not shown** — the absence of a `community_member_display` row.
- A **community may forbid it outright**: `communities.allow_member_display = false` (the
  default) overrides any member's setting.

Effective display = `allow_member_display` AND a `community_member_display` row AND the viewer
satisfies its scope. All three are evaluated **server-side**, in a DEFINER RPC — never by the
client filtering a list it was already given.

Why this is fenced: if several members of a private community display it publicly, the
community's existence and a partial roster become readable by anyone. For the PTA case that is
a list of parents at a named school. One member must not be able to out a group.

Note the happy accident this preserves: `useProfileSlices` queries `slice_members` for another
user and gets **zero rows** under C2, so membership does not leak onto profiles today. 20-03
must not "fix" that by widening the policy.

**Inward visibility is a second, separate setting (Chris, 2026-12-27).** Members seeing each
other within a community is a moderator-set property of the community, not a member preference:

```
  communities.roster_visibility  text NOT NULL DEFAULT 'anonymous'
                                 CHECK (roster_visibility IN ('anonymous','members'))
```

- `anonymous` — the default. No member can enumerate the community. Authorship on posts is
  unaffected; this governs the roster, not the feed.
- `members` — any member may see the roster, rendered as `username` per §7.4a. Smaller groups
  benefit from knowing who they are talking to.

Moderators can always read the roster, under both settings, because removal (§7.4) requires it.
So `community_roster(community_id uuid)` has **two branches**: moderator, always; member, only
when `roster_visibility = 'members'`. Both evaluated inside the DEFINER, never client-side.

The two settings are independent and must not be collapsed: `roster_visibility` is who can look
**in**, `allow_member_display` is what a member may advertise **out**. A community can be
inwardly open and outwardly silent, which is the PTA case.

### 7.6 On screen

The nav already has the right shape. `NavSidebar.tsx:573-600` renders a **"Community"** section
holding "Volunteer team" directly above Friends and Member Directory — exactly where Chris
wants communities. It becomes a list:

```
  Community
  ---------------------------
  [icon]  EV Volunteer Team
  [icon]  Braver Angels
  [    ]  Friends
  [    ]  Member Directory
```

Clicking one opens that community's hub — the slice feed surface it already has.

`TabKey` (C6) gains a community form; the builder picks the encoding (a template literal type
such as `community:${string}` is the obvious one). `tsc -b` then enumerates the work. Two
details that will not announce themselves:

- `cs_active_tab` in `localStorage` persists a tab key. A remembered community the member has
  since been removed from must fall back to a default tab, not render an empty shell.
- `AppShell` mounts every feed panel at once and hides the inactive ones. With thousands of
  communities that stops being viable — **mount the active community's panel only**, and accept
  losing scroll-position preservation across community switches. Flagged as the one place the
  existing pattern must not be copied.

### 7.7 Braver Angels' mark — shipping without it

Braver Angels' own brand hub states, verbatim: *"Never recreate the logo or rearrange pieces of
it."* and *"Never change the colors or fonts."* Their logo page lists Standard, Program and
Alliance logos; **no standalone symbol is published**. Lifting the red-and-blue mark out of the
lockup is the specific thing their guide forbids.

**Chris's decision: ship with no mark.** `icon_url` is NULL, the community renders name-only,
and the icon slot is built so an asset drops in later. Chris will approach Braver Angels
(`outreach-marketing@braverangels.org` is their listed contact) for a symbol-only file and
written permission. **No Braver Angels image is to be committed to this repo until he says that
permission exists.** EV has no counsel; this is a written reservation by the trademark owner.

### 7.8 The rename

"Volunteer team" becomes **"EV Volunteer Team"** as `communities.name`. The six hardcoded
strings (`AppShell.tsx:654`, `NavSidebar.tsx:576`, `SliceTabBar.tsx:21`,
`useJurisdictionName.ts`, `geoidToWiki.ts:240`, `sliceCopy.ts`) are replaced by reads of that
row. `HeroBanner.tsx:378`'s "Empowered.vote volunteer team" is prose and gets Chris's wording.

## 8. Increments

| # | What | Depends on |
|---|---|---|
| 20-01 | `communities` + `community_moderators`; UI reads the list; rename; Braver Angels created with Chris seeded as its member and moderator; the C10 `useEnsureSlices` hardening | — |
| 20-02 | Invites: table, DEFINER accept/leave/remove, `community_invite` notification, friends-list and search invite UI, moderator remove, the invitations surface (§10.4) | 20-01 **and A1** |
| 20-03 | The roster: `roster_visibility`, `community_roster` with its two branches, the members surface | 20-01 |
| 20-04 | Member-level profile display with the `allow_member_display` override | 20-01 |
| 20-05 | Email invitations to people with no account | ev-accounts |
| 21 | **The calendar**, built against communities | 20-01 |

**A1 — the ev-accounts prerequisite.** Stop calling `assignVolunteerIfEligible`, deploy, confirm;
then flip EV Volunteers to `slice_type = 'community'` here. §7.2 has the order and what the
wrong order costs. This is the one piece of Phase 20 that is not in this repo, and 20-02 cannot
ship for EV Volunteers without it. Braver Angels does not depend on it — it is a `community` row
from birth, which the engine never touches.

20-01 gets Braver Angels running with Chris in it and needs no invite UI at all. EV Volunteers
keeps working throughout, on its role grant, until A1 lands.

## 9. Verification this phase owes

- `check:anon-read` after every migration here, and specifically that the anon-executable DEFINER
  set is still exactly the four public RPCs (C5).
- `check:write-access` 63 (the two duplicated lists still match the SQL literal, and neither has
  gained `community`) and 82 (any new `connected_profiles` reader is enumerated).
- A live assertion that a **non-member cannot read a community's posts** — the point of goal 4,
  and the one claim that a green type-check cannot support.
- 🔴 **`check:place-entry` 8 WILL go red, and it is right to.** It asserts
  `back.railTabs.join(',') === 'city,county,state,federal,unified,volunteer'` — an exact string
  over the whole rail (`check-place-entry.mjs:1383`). Seeding Braver Angels adds a seventh tab
  and breaks that equality. The assertion's real subject is that a community tab **disappears
  while visiting a place and returns on leaving** (`placeSlices` never carries one), so rewrite
  it to that fact over the community set rather than to a frozen list of six. Do not relax it to
  a `startsWith` or a length check: the disappear-and-return pair is the whole assertion.

## 10. Calls made after the design review (mine, not Chris's — check these)

A builder read this document cold and asked eight questions. Three went back to Chris (§7.5 is
one of them). These five I settled myself, and they are marked as my calls so they can be
overruled on sight.

1. **`scope = 'public'` means any signed-in member, never a signed-out visitor.** A genuinely
   anon display would need a fifth anon-executable DEFINER, which changes `check:anon-read` 3a
   and makes a private community's *name* readable by anyone — the exact thing §4's leak
   anti-goal and the PTA reasoning exist to prevent. The conservative reading is the one that
   matches the fence Chris already endorsed.
2. **A community post removal is its own narrow DEFINER**, `community_remove_post`, authorising
   on `community_moderators` plus the post's `slice_id`. It is not `mod_action` and does not
   inherit its reach. It writes an `action_log` row with a new nullable `community_id` so the
   two authorities stay distinguishable in one audit trail rather than growing a second one.
3. **No production user id goes into a committed migration.** `EmpoweredVote/civic-spaces` is a
   public repo; a seeded membership row would publish a real person's internal id and a private
   community's roster. The migration creates the `slices` and `communities` rows (a slug and a
   name, which are not secrets). The two user-keyed rows — Chris's membership and his
   moderatorship — are applied by hand and recorded in the phase's verification doc.
4. **Pending invitations get their own surface**: an "Invitations" item in the Community nav
   section, rendered only when the member has one, with the notification bell linking to it.
   `useNotificationRouting` resolves to a tab the member already holds, and an invite is by
   definition to a space they are not in, so the existing routing cannot carry this.
5. **The nav list is built with overflow from the start** — a flat list to about ten, then a
   "See all" affordance. Assumption, stated so it can be corrected: a typical member belongs to
   a handful of communities, not fifty. Building the overflow now costs little; discovering the
   number after 20-01 means rebuilding the surface this phase exists to build.

## 11. Left to the builder

- The `TabKey` encoding, and whether community routing becomes a wouter route rather than tab
  state. Tab state is the smaller change; a route is the better long-term answer and the builder
  should say which they chose and why.
- Whether `communities` is read through a plain RLS SELECT (members only) or a DEFINER RPC. Both
  work; the RPC is needed anyway for the roster.
- Query-key shape for React Query, and whether community lists are hoisted to `AppShell` the way
  `useRepresentatives` is. They should be — every-panel-mounted is why that rule exists.
- Migration file naming follows this repo's timestamp convention. The ev-accounts DB allocator
  rule does **not** apply here.
