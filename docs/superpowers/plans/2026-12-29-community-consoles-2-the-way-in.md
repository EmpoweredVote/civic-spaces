# Community consoles and governance — Plan 2 of 3: the way in

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A super-admin stands a community up (plan 1); this plan is how people get into it — an invite that names its recipient, a card that states the terms before they accept, and the ability to leave.

**Architecture:** An invite is a row in `civic_spaces.community_invites` plus a notification, never a link or a code. Every state change goes through a `SECURITY DEFINER` function that re-checks authority in its own body. The invitee is **not yet a member**, and the three policies that reach a community (`communities_select_member`, `community_moderators_select_own`, `slice_members_select_own`) all key on membership — so an invitee can read nothing about the community through table policies, and the invitation card's contents must come from a DEFINER scoped to invites addressed to the caller. That single fact drives most of this plan.

**Tech Stack:** Postgres 15 / Supabase RLS · React 19 · TypeScript · Vite 6 · Tailwind v4 · wouter · TanStack Query · `@supabase/supabase-js` · `sonner`

**Spec:** `docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md` (approved 2026-12-29), §8.3 primarily, with §8.1, §8.6 and §8.8.

**Depends on:** Plan 1, merged as `a06b366` and **applied to production** 2026-12-29. `civic_spaces.moderators` holds 2 rows, `moderation_reasons` holds 4, `create_community` and `admin_list_communities` exist.

---

## Global Constraints

Every task's requirements implicitly include this section. Values are copied from the spec verbatim.

1. **C5 — every new `SECURITY DEFINER` in `civic_spaces` is anon-callable the moment it is created.** `REVOKE EXECUTE ON FUNCTION … FROM PUBLIC, anon;` beside each `CREATE FUNCTION`, then `GRANT EXECUTE … TO authenticated`. `check:write-access` **99** globs every migration and computes "new" from the migration set, so a missing revoke fails without anyone adding it to a list.
2. **A REVOKE that cannot revoke does not error.** Read the privilege back with `has_function_privilege` / `has_table_privilege` in the same transaction. A migration verified on "it did not raise" is not verified.
3. **C12 — this repo is public. No production user id in any committed file**, migrations included. Seed and test by `display_name` sub-select, or take the id as a function argument at call time.
4. **C11 / ADR 0007 — display `display_name` unconditionally. Never read or display `legal_name`.** It is not a column on `connected_profiles`; do not add a `tier` branch to reach a different name.
5. **C4 — `connected_profiles` exposes five columns to `authenticated`:** `user_id`, `display_name`, `avatar_url`, `tier`, `created_at`. Selecting **or filtering on** `account_standing`, `is_suspended`, `updated_at` or `ui_theme` is a `42501` for the whole request. A DEFINER may read them; a client may not.
6. **C3 — the invite search goes through `discoverable_members`.** Do not add a second search. It hides suspended accounts server-side.
7. **§8.8 — the roster is an ATTRIBUTION read, not a discovery read.** A moderator must see every member in order to remove one, suspended members included. The roster must **not** go through `discoverable_members`. These are the two new `connected_profiles` readers and they sit on opposite sides of guard **82**.
8. **§8.6 — page on what the paged query READ (`fetched`), never on what survived a filter.** `check:write-access` **85** and **100** are the precedent.
9. **A community display name is a ROW VALUE and must never be a literal in `src/`** — `check:write-access` **92**. This plan extends the same rule to a **person's** display name. Both controls are carried; `devMockData.ts` stays the one deliberate exemption.
10. **One generic `forbidden`.** A caller must not learn from an error whether they are unknown, a member, a community moderator, a platform moderator or a super-admin. `mod_action` sets the precedent.
11. **Hoist shared hooks to `AppShell`.** Every geographic feed panel is mounted at once. Communities deliberately mount only the active panel — do not copy the every-panel pattern into a console.
12. **No migration is applied to production inside a task.** Rehearse inside `BEGIN; … ROLLBACK;` and read the counts back. Applying is a separate, explicitly authorised step after the branch is reviewed, exactly as plan 1 did.
13. **Commit after every task.**

### Decisions this plan makes that the spec left open

Stated here so a reviewer can check them rather than discover them.

- **Status vocabulary: `pending` / `accepted` / `declined` / `revoked`.** §13 asked which and why. `friendships` uses `REQ_LOW`/`REQ_HIGH` because a friendship is symmetric and the row itself must encode direction; an invite is asymmetric and already carries `inviter_id` and `invitee_id`, so direction needs no encoding in the status. Terminal rows are **kept, never deleted**, so a re-invite after a decline is visible to the moderator who sends it and plan 3's trail has something to read.
- **The Invitations surface is a route, `/invitations`**, rendered with the shell hidden, the same pattern `/admin` uses. It is a full-attention surface: these are terms someone is agreeing to, not a corner of a sidebar. It also makes the notification's click target trivial.
- **The Manage tab ships its People group only in this plan.** Settings (`roster_visibility`, `allow_member_display`) and History (the trail) arrive in plan 3, which is where the data they read is created. The per-moderator `can_invite` toggle — which §8.3 explicitly scopes into this increment — renders beside each co-moderator inside People rather than in a Settings group.
- **A minimal "How communities work" panel ships here**, because the card links to it and a card that asks for trust must not link to nothing. It carries the three things that are true in plan 2: who moderates here, who can read this space, and that EV admins can read it and what is recorded when one does. Plan 3 adds the removal trail to the same panel.
- **`community_member_display` (§8.8) is NOT in this plan.** The card's promise — *"Your membership stays off your profile unless you turn it on"* — is strictly kept today: `useProfileSlices` reads another member's `slice_members` and gets zero rows, and nothing here changes that. The promise is a floor, and shipping the switch later does not break it. ⚠️ **Plan 3 owns it**; it must not be lost. The visible cost of deferring: a member who goes looking for the switch does not find one.
- **`NotificationEventType` stays a TypeScript union**, unlike `FlagCategory` which plan 1 widened to `string`. The two look alike and are opposites: a moderation reason is **data** a super-admin adds as a row, while an event type needs a render branch in `NotificationItem.tsx` to mean anything, so a value with no branch is a bug the union correctly refuses. Do not "finish plan 1's job" here.

---

## Review Focus

The input classes the spec implies but that no task's main tests exercise, most likely to bite first. Each has a test added to the task that owns the code.

1. **Inviting someone who is already a member.** The obvious path writes a second `slice_members` row and the member silently counts twice in the roster and every count. Task 3 refuses it.
2. **A community whose moderators have all left.** The byline generator is handed an empty list and the card reads `Moderated by` followed by nothing — on the one surface whose copy cannot be revised. Task 1 pins the zero case.
3. **The last moderator leaving.** `leave_community` succeeds, nobody can invite, nobody can appoint, and only a super-admin can repair it. Task 4 refuses it.
4. **Accepting the same invite twice, or accept racing decline.** Two membership rows, or a terminal status that flips back to another terminal status. Task 3 makes the transition conditional on `status = 'pending'` in the UPDATE's own WHERE clause.
5. **An account suspended after an invite was sent, then accepting it.** `discoverable_members` hides suspended accounts from *search*, which is not the same as refusing *acceptance* — the invite already exists. Task 3 refuses it, server-side.

---

## File Structure

🔴 **`2026TTTT` is not a placeholder to leave in.** Pick the three timestamps at execution time, after `git fetch`, from the highest migration on `origin/main` — not from the highest on disk. Plan 1 was written against `20261229000000` and PR #250 landed that exact name while the plan was being executed, which cost a renumbering mid-flight. Re-check before the commit **and** again before the push.

| File | Responsibility |
|---|---|
| `supabase/migrations/2026TTTT000000_community_invites.sql` | the table, its RLS, the partial unique index, the `community_invite` notification type and its trigger |
| `supabase/migrations/2026TTTT000100_invite_lifecycle.sql` | `invite_to_community`, `accept_community_invite`, `decline_community_invite`, `revoke_community_invite`, `my_community_invites` |
| `supabase/migrations/2026TTTT000200_roster_and_appointment.sql` | `leave_community`, `community_roster`, `appoint_community_moderator`, `remove_community_moderator`, `set_moderator_can_invite` |
| `src/lib/invitationCard.ts` | **pure.** The card's fixed copy, the moderator byline generator, the A1 notice builder. Importable by the guard without React. |
| `src/hooks/useMyInvites.ts` | the invitee's pending invites, from `my_community_invites` |
| `src/hooks/useInviteActions.ts` | accept / decline mutations |
| `src/hooks/useCommunityRoster.ts` | paged roster — **attribution** reader |
| `src/hooks/useCommunityInvites.ts` | a moderator's sent invites (pending/accepted/declined/revoked), paged |
| `src/hooks/useCommunityAdmin.ts` | invite, revoke, leave, appoint, remove-moderator, can-invite mutations |
| `src/components/InvitationsPage.tsx` | the `/invitations` route shell |
| `src/components/InvitationCard.tsx` | one invite, rendering the fixed copy |
| `src/components/CommunityManage.tsx` | the Manage tab shell |
| `src/components/CommunityPeople.tsx` | the People group: roster, pending invites, invite search, co-moderators |
| `src/components/HowCommunitiesWork.tsx` | the minimal governance panel |
| `scripts/check-write-access.mjs` | assertions **102–108** |
| `src/lib/devMockData.ts` | fixtures: invites, roster, moderators |
| `src/types/database.ts` | `CommunityInvite`, `RosterMember`, `NotificationEventType` gains `community_invite` |
| `src/components/NotificationItem.tsx` | the `community_invite` render branch |
| `src/components/AppShell.tsx` | the Manage tab, the nav rail Invitations entry |
| `src/App.tsx` | the `/invitations` route |

---

## Task 1: The invitation card's copy, pinned

The one string in this design that cannot be revised after people accept on it. It lands first, alone, in a pure module a guard can import — the `check:write-access` 49a/49b precedent, which exists because a sentence inlined in JSX is a sentence no check can reach.

**Files:**
- Create: `src/lib/invitationCard.ts`
- Modify: `scripts/check-write-access.mjs` (add 102, 103, 104)

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `CARD_COPY` — a frozen object with keys `whoCanRead`, `whoCant`, `howModerationWorks`, `profileLine`, `moderationBullets` (a two-string array), `readBullets`, `cantBullets`, `link`, `accept`, `decline`.
  - `moderatorByline(names: readonly string[]): string`
  - `managedElsewhereNotice(communityName: string): string`

- [ ] **Step 1: Write the failing assertions in `scripts/check-write-access.mjs`**

Add an import beside the existing ones:

```js
import { CARD_COPY, moderatorByline, managedElsewhereNotice } from '../src/lib/invitationCard.ts'
```

Then three assertions, numbered **102, 103, 104** (101 is the highest in use; the file is not in numeric order, so grep for `check('10` before assuming):

```js
check(
  '102',
  "the invitation card's four headings and both moderation bullets are Chris's words, verbatim",
  CARD_COPY.whoCanRead === 'WHO CAN READ THIS' &&
    CARD_COPY.whoCant === "WHO CAN'T" &&
    CARD_COPY.howModerationWorks === 'HOW MODERATION WORKS' &&
    CARD_COPY.moderationBullets[0] === 'Moderators can remove posts and remove members' &&
    CARD_COPY.moderationBullets[1] === 'Every removal is shown to members, with the reason' &&
    CARD_COPY.profileLine === 'Your membership stays off your profile unless you turn it on.',
  'this copy is the terms people accept on. Changing it changes the terms for everyone who already did.',
)

check(
  '103',
  'the moderator byline is GENERATED at 0, 1, 2 and 3+ moderators',
  moderatorByline([]) === 'Moderated by this community' &&
    moderatorByline(['Kades']) === 'Moderated by Kades' &&
    moderatorByline(['Kades', 'Jordan']) === 'Moderated by Kades and Jordan' &&
    moderatorByline(['Kades', 'Jordan', 'Sam']) === 'Moderated by Kades and 2 others',
  'the plural case is live in EV Volunteers today; a byline that only ever sees one moderator is an assertion that passes on the one case that works.',
)

check(
  '104',
  'no person or community display name is a literal in the card module',
  (() => {
    const src = readFileSync(new URL('../src/lib/invitationCard.ts', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')
    return !/Kades|chrisandrewsedu|Braver Angels|EV Volunteer/i.test(src)
  })(),
  'guard 92 forbids a community name in src/; a person\'s name is the same rule. Every name on this card arrives as an argument.',
)
```

- [ ] **Step 2: Run the guard and watch 102–104 fail**

Run: `npm run check:write-access`
Expected: FAIL — the import throws `Cannot find module '../src/lib/invitationCard.ts'`.

🔴 A module-not-found crashes the whole guard run, so no assertion can be seen failing individually. Write the module first with the real signatures and bodies that `throw new Error('not implemented')`, re-run, and confirm 102 and 103 fail **at their own call sites**. This is the same trap plan 1 hit at its Task 1.

- [ ] **Step 3: Implement `src/lib/invitationCard.ts`**

`CARD_COPY` is a `const` object with `as const`. The byline:

- 0 names → `'Moderated by this community'`. ⚠️ **Review Focus 2.** A community whose moderators have all left must not render `Moderated by` and nothing. This wording states the fact without naming someone who is not there.
- 1 → `Moderated by ${a}`
- 2 → `Moderated by ${a} and ${b}`
- 3+ → `Moderated by ${a} and ${n - 1} others`

`managedElsewhereNotice(name)` returns:
`${name} is still managed by the accounts system. Membership here moves once that changes.`

🔴 It **takes the name as an argument** and never writes it. The spec's own rendering of this sentence names a community; guard 92 would fail on that literal, and correctly.

- [ ] **Step 4: Run the guard and watch 102–104 pass**

Run: `npm run check:write-access`
Expected: PASS, with the file's total rising by 3.

- [ ] **Step 5: Mutation-test 102 and 104**

Change `'WHO CAN READ THIS'` to `'Who can read this'` and re-run: 102 must FAIL. Restore. Add `const x = 'Kades'` to the module and re-run: 104 must FAIL. Restore, and re-run to confirm green. A copy pin nobody has watched fail is a copy pin nobody has tested.

- [ ] **Step 6: Commit**

```bash
git add src/lib/invitationCard.ts scripts/check-write-access.mjs
git commit -F <message file>
```

Write the message to a file. 🔴 A backtick inside a `-m` string is executed by the shell and silently eats the word.

---

## Task 2: `community_invites`, the notification type, and the trigger

**Files:**
- Create: `supabase/migrations/2026TTTT000000_community_invites.sql`
- Modify: `src/types/database.ts`, `src/components/NotificationItem.tsx`, `scripts/check-write-access.mjs` (105)

**Interfaces:**
- Consumes: `civic_spaces.communities(id)`, `civic_spaces.notifications`.
- Produces: table `civic_spaces.community_invites (id uuid pk, community_id uuid not null references communities(id) on delete cascade, invitee_id text not null, inviter_id text not null, status text not null default 'pending', created_at timestamptz not null default now(), responded_at timestamptz)`.

- [ ] **Step 1: Write the failing assertion 105**

```js
check(
  '105',
  "NotificationEventType and the migration's CHECK agree on the event types",
  (() => {
    const ts = readFileSync(new URL('../src/types/database.ts', import.meta.url), 'utf8')
    const sql = readFileSync(new URL('../supabase/migrations/2026TTTT000000_community_invites.sql', import.meta.url), 'utf8')
    return /'community_invite'/.test(ts) && /'community_invite'/.test(sql)
  })(),
  'a notification written with a type the client cannot render shows a blank row in the bell.',
)
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npm run check:write-access`
Expected: FAIL at 105 — neither file carries the string.

- [ ] **Step 3: Write the migration**

Sections, in this order, with a header comment explaining the invitee-reads-nothing problem:

1. The table, with `CONSTRAINT community_invites_status_check CHECK (status IN ('pending','accepted','declined','revoked'))`.
2. **A partial unique index**, which is the whole concurrency story for Review Focus 1 and 4:
   `CREATE UNIQUE INDEX community_invites_one_pending ON civic_spaces.community_invites (community_id, invitee_id) WHERE status = 'pending';`
   A plain `UNIQUE (community_id, invitee_id)` would forbid re-inviting someone who declined, which is a real need.
3. An index on `(invitee_id, status)` — `my_community_invites` reads exactly this.
4. RLS enabled. **One policy only:** `community_invites_select_own` `FOR SELECT TO authenticated USING (invitee_id = civic_spaces.current_user_id())`. No INSERT/UPDATE/DELETE policy at all — every write goes through a DEFINER, the way `slice_members` already works.
5. `REVOKE ALL … FROM PUBLIC, anon; GRANT SELECT ON … TO authenticated;`
6. `ALTER TABLE civic_spaces.notifications DROP CONSTRAINT notifications_event_type_check;` then re-add it with `'community_invite'` appended to the existing four. One transaction: between the two statements the column is unconstrained.
7. The trigger. `AFTER INSERT ON community_invites FOR EACH ROW WHEN (NEW.status = 'pending')`, a `SECURITY DEFINER` function with `SET search_path = ''` that inserts a `community_invite` notification with `recipient_id = NEW.invitee_id`, `actor_id = NEW.inviter_id`, `reference_id = NEW.id::text`.
   🔑 A trigger rather than a line inside `invite_to_community`, matching the `friend_request` precedent in `20260328100000`: a later writer that forgets to notify cannot exist.
   ⚠️ Do **not** copy phase 4's `ON CONFLICT … DO UPDATE` grouping. That exists to collapse many friend requests into one row; an invite is one decision per community and must not be merged with another community's.

- [ ] **Step 4: Rehearse the migration on production inside a transaction**

Run the whole file inside `BEGIN; … ROLLBACK;` through `mcp__supabase-local__execute_sql`, with a verify block before the rollback asserting: the table exists; the partial index exists; `anon` cannot SELECT it (`has_table_privilege` read back); the notifications CHECK contains all five types; and an inserted test invite produced exactly one notification row.

Expected: all assertions pass, then `ROLLBACK`, then a read-only re-count confirming `community_invites` does **not** exist in production.

🔴 **Do not apply.** Global Constraint 12.

- [ ] **Step 5: Add the type and the render branch**

`src/types/database.ts`: add `| 'community_invite'` to `NotificationEventType`, and a `CommunityInvite` interface mirroring the table in camelCase.

`src/components/NotificationItem.tsx`: a branch beside the existing four. Its text names the community, which arrives in the notification's joined data — **never a literal** (guard 92).

- [ ] **Step 6: Run the guard and the build**

Run: `npm run check:write-access` → Expected: PASS, 105 included.
Run: `npm run build` → Expected: green.

- [ ] **Step 7: Commit**

---

## Task 3: The invite lifecycle

**Files:**
- Create: `supabase/migrations/2026TTTT000100_invite_lifecycle.sql`
- Modify: `scripts/check-write-access.mjs` (106)

**Interfaces:**
- Consumes: `community_invites`, `communities`, `community_moderators`, `slice_members`, `slices`, `connected_profiles`, `civic_spaces.current_user_id()`.
- Produces, all `SECURITY DEFINER`, `SET search_path = ''`, revoked from `PUBLIC, anon`, granted to `authenticated`:
  - `invite_to_community(p_community_id uuid, p_invitee_id text) RETURNS uuid`
  - `accept_community_invite(p_invite_id uuid) RETURNS void`
  - `decline_community_invite(p_invite_id uuid) RETURNS void`
  - `revoke_community_invite(p_invite_id uuid) RETURNS void`
  - `my_community_invites() RETURNS TABLE (invite_id uuid, community_id uuid, community_name text, community_tagline text, moderator_names text[], inviter_name text, created_at timestamptz)`

- [ ] **Step 1: Write the failing assertion 106**

```js
check(
  '106',
  'every membership-writing function gates on the slice actually being a community',
  (() => {
    const sql = readFileSync(new URL('../supabase/migrations/2026TTTT000100_invite_lifecycle.sql', import.meta.url), 'utf8')
      .replace(/^\s*--.*$/gm, '')
    const fns = sql.split(/CREATE OR REPLACE FUNCTION/).slice(1)
    const writers = fns.filter((f) => /invite_to_community|accept_community_invite/.test(f.slice(0, 120)))
    return writers.length === 2 && writers.every((f) => /slice_type\s*=\s*'community'/.test(f))
  })(),
  "C10: the ev-accounts engine reconciles the volunteer roster on EVERY /assign, so a membership written against a 'volunteer' slice is silently deleted on the invitee's next assign.",
)
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npm run check:write-access`
Expected: FAIL at 106 — the migration does not exist.

- [ ] **Step 3: Write the migration**

Each function opens with `v_caller text := civic_spaces.current_user_id();` and raises a generic `'forbidden'` for every authority failure (Global Constraint 10).

**`invite_to_community`** — in order:
1. The caller holds a `community_moderators` row for `p_community_id` with `can_invite`, **or** is a platform moderator (`civic_spaces.moderators`). Else `forbidden`.
2. The community's slice is `slice_type = 'community'`. Else `RAISE EXCEPTION 'this community is still managed elsewhere'`. **Review Focus / C10.**
3. `p_invitee_id` exists in `connected_profiles`. Else `'that member does not exist'`.
4. 🔴 **The invitee is not already in `slice_members` for that slice.** Else `'already a member'`. **Review Focus 1.**
5. Insert the invite; return its id. A duplicate pending invite raises on the partial unique index, which is the correct answer.

**`accept_community_invite`** — the whole transition is one statement, because a check-then-update is a race:

```sql
UPDATE civic_spaces.community_invites
   SET status = 'accepted', responded_at = now()
 WHERE id = p_invite_id
   AND invitee_id = v_caller
   AND status = 'pending'
RETURNING community_id INTO v_community_id;

IF v_community_id IS NULL THEN
  RAISE EXCEPTION 'forbidden';
END IF;
```

🔴 `status = 'pending'` lives in the **WHERE clause of the UPDATE**, not in an `IF` above it. **Review Focus 4**: two concurrent accepts both pass a prior `SELECT`, and only one can win this. Then, still inside the function:

6. Re-check the slice is `slice_type = 'community'` (the type could have changed between invite and accept).
7. 🔴 **Re-check the caller is not suspended** — `SELECT is_suspended FROM civic_spaces.connected_profiles WHERE user_id = v_caller`, refusing if true. **Review Focus 5.** `discoverable_members` hides suspended accounts from *search*; it says nothing about an invite that already exists. A DEFINER may read this column; the client may not (C4).
8. `INSERT INTO civic_spaces.slice_members (user_id, slice_id) VALUES (v_caller, v_slice_id);`

**`decline_community_invite`** — the same single-statement transition to `'declined'`, no membership write.

**`revoke_community_invite`** — authority is the inviter or any moderator of that community or a platform moderator; transition `'pending'` → `'revoked'`.

**`my_community_invites`** — 🔴 **this is the function the invitation card is rendered from.** The caller is not a member, so it is the only way they can learn the community's name or who moderates it. It returns only rows where `invitee_id = v_caller AND status = 'pending'`, joins `communities` for the name and tagline, and aggregates moderator `display_name`s into `moderator_names` ordered by `granted_at` so the byline is stable between renders. No user ids are returned for moderators — the card needs names, and an id is reach the invitee has not been given.

- [ ] **Step 4: Rehearse all five functions on production, in one rolled-back transaction**

Create a scratch community through `create_community` (plan 1's function) inside the transaction, then drive each arm and print a labelled row count per arm:

| Arm | Expected |
|---|---|
| moderator invites a non-member | an invite row, status `pending`, 1 notification |
| the same invite again | raises on `community_invites_one_pending` |
| inviting an existing member | `RAISED: already a member`, 0 new rows |
| an ordinary member invites | `RAISED: forbidden` |
| invitee accepts | `slice_members` +1, status `accepted` |
| invitee accepts **again** | `RAISED: forbidden`, `slice_members` unchanged |
| a third party accepts someone else's invite | `RAISED: forbidden` |
| invitee declines a second pending invite | status `declined`, `slice_members` unchanged |
| invite against a `volunteer`-typed slice | `RAISED: this community is still managed elsewhere` |
| **an invitee suspended after the invite was sent, accepting** | `RAISED: forbidden`, `slice_members` unchanged — **Review Focus 5**. Suspend inside the transaction by setting `is_suspended` on the mirror; it is rolled back with everything else |
| `my_community_invites` as the invitee | 1 row, `community_name` present, `moderator_names` non-empty |
| `my_community_invites` as a stranger | 0 rows |
| `has_function_privilege('anon', …)` for all five | **false** |

Then `ROLLBACK` and re-read `slice_members` and `communities` counts to prove nothing persisted.

- [ ] **Step 5: Run the guard**

Run: `npm run check:write-access`
Expected: PASS, 106 included. Then mutation-test it: delete the `slice_type = 'community'` line from `accept_community_invite`, re-run, confirm 106 FAILs, restore.

- [ ] **Step 6: Commit**

---

## Task 4: Leaving, the roster, and appointment

**Files:**
- Create: `supabase/migrations/2026TTTT000200_roster_and_appointment.sql`

**Interfaces:**
- Produces, all DEFINER, `search_path = ''`, revoked from `PUBLIC, anon`:
  - `leave_community(p_community_id uuid) RETURNS void`
  - `community_roster(p_community_id uuid, p_search text DEFAULT NULL, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0) RETURNS TABLE (user_id text, display_name text, avatar_url text, tier text, joined_at timestamptz, is_moderator boolean, can_invite boolean, fetched integer)`
  - `appoint_community_moderator(p_community_id uuid, p_user_id text) RETURNS void`
  - `remove_community_moderator(p_community_id uuid, p_user_id text) RETURNS void`
  - `set_moderator_can_invite(p_community_id uuid, p_user_id text, p_can_invite boolean) RETURNS void`

- [ ] **Step 1: Write the rehearsal's RED case first**

Before writing the migration, write the probe that proves the last-moderator hazard is real, and run it against a scratch community created in a rolled-back transaction: a community with exactly one moderator, that moderator calls a naive `DELETE FROM slice_members`. Read back `moderator_count` and confirm it reaches **0** with members still present. That measured zero is what Step 3's guard clause exists for. **Review Focus 3.**

- [ ] **Step 2: Write the migration**

**`leave_community`** — the caller removes their own membership and their own `community_moderators` row if any. 🔴 **Refuse if the caller is the community's last moderator**, with `RAISE EXCEPTION 'appoint another moderator before you leave'` — a named error, not `forbidden`, because this one is actionable and tells the caller nothing they should not know about their own community. A community with no moderator can invite nobody and appoint nobody, and only a super-admin can repair it.

**`community_roster`** — authority: a member of the community, a moderator of it, a platform moderator, or a super-admin. Else `forbidden`.
🔴 **This is an ATTRIBUTION read (§8.8). It must NOT call `discoverable_members` and must NOT filter on `is_suspended`** — a moderator has to see a suspended member in order to act on them. Built as a **CTE**, not a temp table: plan 1's `admin_list_communities` used `CREATE TEMP TABLE … ON COMMIT DROP` and raised `42P07` on a second call in one transaction. Order by `display_name, user_id` — the `, user_id` tiebreaker is load-bearing under LIMIT/OFFSET. Return `fetched` as `(SELECT count(*) FROM page)` so the client pages on what was read.

**`appoint_community_moderator`** — a community moderator may appoint only within their own community; a platform moderator may appoint anywhere. The appointee must already be a member. Idempotent via `ON CONFLICT DO NOTHING`.

**`remove_community_moderator`** — same authority, plus 🔴 refuse removing the **last** moderator, same clause as `leave_community`.

**`set_moderator_can_invite`** — same authority; updates one boolean.

⛔ **Do not implement "only a platform moderator may create another platform moderator" here.** That rule governs `civic_spaces.moderators`, which is the platform tier, and nothing in this plan writes that table. It is named in §8.3 and belongs with the admin console work.

- [ ] **Step 3: Rehearse every arm, rolled back**

| Arm | Expected |
|---|---|
| sole moderator calls `leave_community` | `RAISED: appoint another moderator before you leave` |
| second moderator appointed, then the first leaves | succeeds; `moderator_count` 1, `member_count` drops by 1 |
| ordinary member leaves | succeeds, membership gone |
| non-member calls `leave_community` | `RAISED: forbidden` |
| `community_roster` as a member | rows, `fetched` equal to the row count |
| **the same call twice in one transaction** | both return the same count, no `42P07` |
| `community_roster` paged `p_limit 2` | page 1 `fetched` 2, page 2 `fetched` < 2 ends the list |
| `community_roster` as a non-member | `RAISED: forbidden` |
| a roster containing a suspended member | that member **is returned** (attribution, §8.8) |
| community moderator appoints in **another** community | `RAISED: forbidden` |
| appointing a non-member | `RAISED: that member is not in this community` |
| removing the last moderator | `RAISED` |
| `has_function_privilege('anon', …)` ×5 | **false** |

- [ ] **Step 4: Run `npm run build` and the guard, then commit**

---

## Task 5: The Invitations surface

**Files:**
- Create: `src/hooks/useMyInvites.ts`, `src/hooks/useInviteActions.ts`, `src/components/InvitationsPage.tsx`, `src/components/InvitationCard.tsx`, `src/components/HowCommunitiesWork.tsx`
- Modify: `src/App.tsx`, `src/lib/devMockData.ts`, `src/components/AppShell.tsx` (nav entry), `scripts/check-write-access.mjs` (82's enumeration)

**Interfaces:**
- Consumes: `my_community_invites`, `accept_community_invite`, `decline_community_invite` (Task 3); `CARD_COPY`, `moderatorByline` (Task 1).
- Produces: `useMyInvites(userId)` → `{ invites: CommunityInvite[], isLoading }`, query key `['my-invites', userId]`.

- [ ] **Step 1: Extend guard 82's enumeration and watch it fail**

82 enumerates every `connected_profiles` reader in `src/hooks` and **fails on any file it has not been told about**. Add `useMyInvites.ts` to its list on the **attribution** side — it renders names of people the viewer is not searching for.

Run: `npm run check:write-access`
Expected: FAIL first, if the file does not exist yet — write the hook, then watch 82 pass. 🔴 82 failing on a new file is the guard working; never silence it by widening the pattern.

- [ ] **Step 2: Write the hooks**

`useMyInvites` calls the RPC, maps snake_case to camelCase, `staleTime: 60_000`. Fresh-clone fallback on `!import.meta.env.VITE_SUPABASE_URL` returning `MOCK_INVITES`, which must contain **three** fixtures: a one-moderator community, a two-moderator community and a three-moderator community, so all three byline cases are visible without a database. ⚠️ A fixture set that only exercises the singular case is exactly the failure Review Focus 2 names.

`useInviteActions` exposes `accept` and `decline` mutations; each calls `noteWriteError(error)` beside its throw (the standing rule for any new write path) and invalidates `['my-invites']`, `['communities']` and `['notifications']`.

- [ ] **Step 3: Write `InvitationCard.tsx`**

It renders `CARD_COPY` and `moderatorByline(invite.moderatorNames)` and **writes no copy of its own**. Layout order is the spec's: title, byline, WHO CAN READ THIS, WHO CAN'T, HOW MODERATION WORKS, the profile line standing alone outside both lists, the "How communities work →" link, then Accept and Decline.

🔴 Light and dark, desktop and mobile, all four. `disabled:opacity-50` is forbidden on any control containing text — plan 1 measured a declared 5.62:1 painting as 2.56:1. Use explicit colour pairs.

- [ ] **Step 4: Write `HowCommunitiesWork.tsx` and the route**

The panel the card links to. Three sections: who moderates here (from `moderatorNames`), who can read this space, and that EV admins can read it and what is recorded when one does — the four words Chris cut from the card *"recorded each time"* get their sentences here, which is the whole reason they were cut.

`src/App.tsx` gains `/invitations`, and `isInvitationsRoute` joins `isAdminRoute` in the shell-hiding condition.

- [ ] **Step 5: Drive it with a harness, four ways**

Extend `scripts/shoot-admin.mjs` into `scripts/shoot-consoles.mjs`, or add a sibling. It must set the `ev_theme` cookie and **assert `documentElement.classList.contains('dark')` matches what it asked for** before shooting — Playwright's `colorScheme` option does nothing here, so a "four-way" run silently becomes two.

Assert: three cards render; the three bylines read exactly the three generated strings; Accept and Decline are reachable by `document.elementFromPoint()` at their centres, not merely present; painted contrast ≥ 4.5:1 via `fillRect` + `getImageData`.

🔴 Use `:visible` in every count selector. A bare `h2` in plan 1's harness counted six headings the page hides with `display:none` rather than unmounting, and would have passed at any fixture size.

Expected: all assertions pass ×4 (dark/light × desktop/mobile).

- [ ] **Step 6: `npm run build`, guards, commit**

---

## Task 6: The Manage tab, People group

**Files:**
- Create: `src/components/CommunityManage.tsx`, `src/components/CommunityPeople.tsx`, `src/hooks/useCommunityRoster.ts`, `src/hooks/useCommunityInvites.ts`, `src/hooks/useCommunityAdmin.ts`
- Modify: `src/components/AppShell.tsx`, `src/lib/devMockData.ts`, `scripts/check-write-access.mjs` (82's enumeration, 107, 108)

**Interfaces:**
- Consumes: every function from Task 4, `invite_to_community` and `revoke_community_invite` from Task 3, `useMemberSearch` (existing), `managedElsewhereNotice` (Task 1).
- Produces: `useCommunityRoster(communityId)` — `useInfiniteQuery`, `PAGE_LIMIT = 50`, `getNextPageParam: (lastPage, allPages) => lastPage.fetched < PAGE_LIMIT ? undefined : allPages.length * PAGE_LIMIT`.

- [ ] **Step 1: Write assertions 107 and 108, and watch them fail**

107 asserts `useCommunityRoster` computes its next page from `fetched` and **not** from the length of the mapped array — the shape guard 85 exists for. 108 is its control: the file list 107 scans must be non-empty, or 107 passes vacuously.

Model both on the existing 85/86 and 100/101 pairs; read those before writing these.

Run: `npm run check:write-access` → Expected: FAIL at 107.

- [ ] **Step 2: Write the hooks**

`useCommunityRoster` → **attribution** side of guard 82. `useCommunityInvites` pages the moderator's sent invites. `useCommunityAdmin` wraps the six mutations, each with `noteWriteError` beside its throw.

The invite search inside People uses the existing `useMemberSearch` — **discovery**, guard 82's other side. 🔴 Two new readers, one on each side, which is precisely the distinction 82 exists to force. Do not let the roster drift onto `discoverable_members` to "reuse the search".

- [ ] **Step 3: Write the People group**

Four regions: the roster (paged, searchable), pending invites (with Revoke), the invite search, and co-moderators (with Appoint, Remove, and the `can_invite` toggle).

🔴 **The A1 gate renders here.** When the community's slice is not `slice_type = 'community'`, invite, remove and leave are **disabled and explained** with `managedElsewhereNotice(community.name)` — the name from the row, never a literal. The server refuses these calls anyway (Task 3); this is so a moderator reads a sentence instead of a `forbidden` toast.

Appointing a moderator shows the irreversibility **in the confirm step**, not in a tooltip.

- [ ] **Step 4: Mount the Manage tab**

Inside the community panel in `AppShell.tsx`, visible only when `activeCommunity.isModerator`. 🔴 Only the active community's panel is mounted — do not copy the mount-everything pattern the five geographic tabs use.

- [ ] **Step 5: Drive the harness again**

Add to the harness: the roster renders past one page with a 51-row fixture (one past `PAGE_LIMIT`); the A1 notice renders for a `volunteer`-typed fixture community and names it from the row; the moderator controls are absent for a non-moderator.

🔴 The 51st row is the assertion. A 50-row fixture passes whether or not pagination works.

- [ ] **Step 6: Full guard sweep**

Run: `npm run build`, `npm run check:write-access`, `npm run check:composition`, `npm run guards:browser`
Expected: all green. `guards:browser` runs all four even after one goes red; read every line, not the exit code alone.

- [ ] **Step 7: Commit**

---

## After the plan

1. **Final whole-branch review** on the most capable model, with this plan's Review Focus passed verbatim.
2. **Then, and only with explicit authorisation: apply the three migrations to production**, in file order, each with its counts read back. `NOTIFY pgrst, 'reload schema'`, wait, then `npm run check:anon-read -- --place federal:US`, which must stay **48 PASS / 0 FAIL** with the anon-executable DEFINER set still exactly four despite ten new DEFINERs.
3. **Then merge.** The database must lead the frontend, as it did for plan 1: merging first ships a console reading functions production does not have.
4. 🔴 **A live assertion that a non-member cannot read a community's posts**, re-run once the roster exists (§10). A green type-check cannot support that claim.
5. Still owed to ev-accounts and still unsent: the **A1 reversal** (C10) and the `public.admin_users` grant report (C2). A1 is the gate on EV Volunteer Team's moderators getting what Braver Angels gets on day one.
