# Community consoles and governance — Plan 3 of 3: the way out

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Removal exists for the first time — and it cannot exist without a reason, a record, a visible marker, a notification to the person it happened to, and an appeal that can reverse it.

**Architecture:** One trail, not two. `civic_spaces.action_log` gains a nullable `community_id`, a `reason_key` foreign key and a stored naming flag, and a CHECK constraint makes a reasonless removal impossible **at the table**, not merely at the function. Removal writes `posts.removed_by` rather than reusing the `is_deleted` bit an author's own deletion sets, so a tombstone can tell "someone withdrew their words" from "an authority took them down". The member-facing History, the appeal queue and the super-admin's reads all read that one trail through `SECURITY DEFINER` functions that decide what the caller may see **server-side** — a name withheld from a member is never sent to their browser.

**Tech Stack:** Postgres 15 / Supabase RLS · React 19 · TypeScript · Vite 6 · Tailwind v4 · wouter · TanStack Query · `@supabase/supabase-js` · `sonner`

**Spec:** `docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md` (approved 2026-12-29). This plan implements **§9 step 3** — §8.4, §8.5, §8.8, the Settings and History groups of §8.1, and the §10 verification those owe.

**Depends on:** Plan 1 (`a06b366`, PR #251) and Plan 2 (`922ef58`, PR #252), both merged and **applied to production**. Live today: `moderation_reasons` (4 rows), `moderators` (2 rows, 1 super-admin), `create_community`, `admin_list_communities`, `community_invites`, the invite lifecycle, the roster, appointment, and `check:write-access` through assertion **111**.

🔴 **Nothing in plans 1 and 2 can remove anything.** That was deliberate — the build order exists so a community cannot have a removal before it has a reason to attach to one. This plan is where that stops being true, and every guard in it is there because of that.

---

## Global Constraints

Every task's requirements implicitly include this section. Values are copied from the spec verbatim.

1. **C5 — every new `SECURITY DEFINER` in `civic_spaces` is anon-callable the moment it is created.** `REVOKE EXECUTE ON FUNCTION … FROM PUBLIC, anon;` beside each `CREATE FUNCTION`, then `GRANT EXECUTE … TO authenticated`. `check:write-access` **99** computes "new" from the migration set, so a missing revoke fails without anyone adding it to a list. `check:anon-read` **3a** asserts the anon-executable DEFINER set is **exactly** the four public RPCs — `get_public_feed`, `get_public_post`, `get_public_replies`, `get_public_slice` — and this plan adds fourteen DEFINERs without changing that number.
2. **A REVOKE that cannot revoke does not error.** Read the privilege back with `has_function_privilege` / `has_table_privilege` in the same transaction, the way `20261229020200` does in its verify block.
3. **The suspension gate is a line inside the function.** These run as `postgres`, which holds BYPASSRLS, so all thirteen RESTRICTIVE policies are skipped in their bodies. Every function here that exercises power over someone else calls `connect.caller_may_write()` and raises `forbidden` if it is false. `check:write-access` **111** enumerates them.
4. **C12 — this repo is public. No production user id in any committed file**, migrations included. Seed and test by `display_name` sub-select, or take the id as an argument at call time.
5. **C4 — `connected_profiles` exposes five columns to `authenticated`:** `user_id`, `display_name`, `avatar_url`, `tier`, `created_at`. Selecting **or filtering on** `account_standing`, `is_suspended`, `updated_at` or `ui_theme` is a `42501` for the whole request. A DEFINER may read them; a client may not.
6. **C11 / ADR 0007 — display `display_name` unconditionally. Never read or display `legal_name`.**
7. **A display name — a community's or a person's — is a ROW VALUE and must never be a literal in `src/`.** `check:write-access` **92** and **104**. `devMockData.ts` stays the one deliberate exemption.
8. **One generic `forbidden`.** A caller must not learn from an error whether they are unknown, a member, a community moderator, a platform moderator or a super-admin. An error that is *actionable by its recipient* is the only exception, and each one is named where it appears.
9. **§8.6 — page on what the paged query READ (`fetched`), never on what survived a filter.** `check:write-access` **85**, **100** and **108** are the precedent; this plan adds the shape a fourth time and it is the one where the filter is a *collapse*.
10. **Hoist shared hooks to `AppShell`.** Only the active community's panel is mounted; do not copy the mount-everything pattern the five geographic tabs use into a console.
11. 🔑 **Two existing guards are owed nothing by this plan, and knowing why saves a wrong edit.** **63** pins that the public and splittable slice-type lists are separate objects and that neither has gained `community`; nothing here touches either, so it must stay green untouched. **82** enumerates `connected_profiles` readers in `src/hooks` — every hook this plan adds resolves names *inside a DEFINER*, so 82 cannot see them at all, and adding one to its ROLE map makes that guard fail as "classified but not found". That is the `useCommunityRoster` precedent, recorded at assertion **107**.
11. **No migration is applied to production inside a task.** Rehearse inside `BEGIN; … ROLLBACK;` and read the counts back. Applying is a separate, explicitly authorised step after the branch is reviewed, exactly as plans 1 and 2 did.
12. **Commit after every task.** Write commit messages to a file and use `git commit -F`; a backtick inside a `-m` string is executed by the shell.
13. 🔴 **`20261230` is not a timestamp to leave in.** Pick the eight timestamps at execution time, after `git fetch`, from the highest migration on `origin/main` — not from the highest on disk. Plan 1 was written against `20261229000000` and PR #250 landed that exact name mid-execution. Re-check before the commit **and** again before the push.

### Decisions this plan makes that the spec left open

Stated here so a reviewer can check them rather than discover them.

- **The prose half of a reason is the existing `action_log.notes` column.** §8.4 names it `reason_note`; adding a second prose column beside `notes`, which `mod_action` already writes, would give a reason two places to hide and a Community Council two columns to read. One key, one prose column, both already on the row.
- 🔴 **Three new notification types, not the two §8.4 names.** The spec says the CHECK gains `community_invite` (shipped in plan 2), `appeal_decided` and `moderation_reversed` — which leaves the removal notification §8.4 requires with no type of its own. `warn` cannot serve it: it is listed TERMINAL in `check:write-access` **110** precisely because it has no destination, and this one's whole job is to carry an Appeal action. So: **`moderation_removed`**, `appeal_decided`, `moderation_reversed`. One type covers both a removed post and a removed membership, branching on the action's `target_type` — the sentence differs, the affordance does not.
- 🔴 **Whether a removal names its subject is decided at WRITE time and stored**, in `action_log.subject_named`. Deriving it at render from the community's current `roster_visibility` means flipping that setting to `members` retroactively names everyone removed while it was `anonymous` — a disclosure those people never had a say in. Review Focus 3.
- **The unnaming is server-side.** `community_history` returns `subject_name` as NULL to a viewer who may not have it. A client that receives the name and declines to paint it has already leaked it to anyone with a network tab.
- **`appeals` keys on `action_log.id`, one appeal per action, enforced by `UNIQUE`.** Not one per appellant and not one per attempt: a second appeal on the same action is a queue the two platform moderators cannot work.
- **Post removal is NOT gated on `slice_type`; member removal is.** C10's hazard is the ev-accounts engine reconciling the *roster* on every `/assign`. It does not touch posts. So a moderator of EV Volunteer Team may remove a post today, and may not remove a member until A1 lands — and the UI says which, by `managedElsewhereNotice`.
- **The flag-queue read is logged once per moderator per community per UTC day.** §8.5 asks for one trail row per call and collapse only on display; `useModQueue` polls every 30 seconds, so "every row" there is 2,880 rows a day per moderator and buries the removals the trail exists to show. The de-duplication is an `IF NOT EXISTS` inside the function, not a unique index — two concurrent polls writing two rows is harmless, and an index on a `now()`-derived expression is not immutable. Admin reads of a community through the four mirrors **do** keep every row, as the spec says.
- **The appeal surface is a route, `/appeal/:actionId`**, shell hidden, the pattern `/admin` and `/invitations` already use. It is also the tap destination `check:write-access` 110 requires for all three new notification types.
- **`community_history` is one function whose arm is chosen by the caller's own authority**, never by an argument. A mode the client picks is a privilege the client picks.
- **The Manage tab's three groups are a segmented control inside the one card**, not three cards and not six sub-tabs. That it is grouped People · Settings · History is Chris's decision (§8.1); this is the layout, which is not.

---

## Review Focus

The input classes the spec implies but that no task's happy path exercises, most likely to bite first. Each has its test added to the task that owns the code.

1. **A post removed before this ships, or deleted by its own author, rendering as a tombstone with a blank actor.** Every `is_deleted` post in production today — in all five public slices and both communities — carries no `removed_by` and no reason. A marker drawn from those columns reads "removed by  for " and accuses nobody of nothing. **No backfill; the null case renders exactly what it renders today.** → Task 3.
2. **A reason key that is retired, or that does not apply to removals, arriving at submit time.** The picker reads active removal reasons; a stale tab, a replayed request or a `flag`-only key posted directly all reach the function. A removal filed under a key the History cannot resolve breaks the promise on the invitation card. → Task 2.
3. **`roster_visibility` flipped to `members` after a removal made while it was `anonymous`.** Every past removal is suddenly named, to the whole community, about people who left under the other setting. → Tasks 1 and 4.
4. **History paging where the per-day collapse shrinks a page.** Fifty rows read, twelve rendered after collapsing an admin's reads — and "a short page is the last page" stops the trail at the first busy day. The `check:write-access` 85 trap, with a collapse instead of a filter. → Task 4.
5. **An appeal filed against an action that has already been reversed, and a second appeal on one action.** Both produce a queue item a moderator can act on twice, and the second uphold writes a membership row that is already there. → Tasks 5 and 6.

---

## File Structure

| File | Responsibility |
|---|---|
| `supabase/migrations/20261230000000_the_record.sql` | `action_log` gains `community_id`, `reason_key`, `subject_named` and its new actions; `posts` gain `removed_by` and `reason_key`; three notification types |
| `supabase/migrations/20261230000100_community_removal.sql` | `community_remove_post`, `remove_community_member` |
| `supabase/migrations/20261230000200_tombstones_in_the_feed.sql` | the two member feed RPCs return removed posts with their actor and reason |
| `supabase/migrations/20261230000300_community_history.sql` | `community_history` — one trail, two arms, collapsed admin reads |
| `supabase/migrations/20261230000400_appeals.sql` | the `appeals` table, `file_appeal`, `my_moderation_action`, `get_mod_queue` v3 |
| `supabase/migrations/20261230000500_appeal_decisions.sql` | `uphold_appeal`, `reject_appeal` — the one deliberate crossing |
| `supabase/migrations/20261230000600_admin_reach.sql` | the four DEFINER mirrors, `admin_action_trail`, and platform-moderator appointment |
| `supabase/migrations/20261230000700_member_display_and_settings.sql` | `community_member_display`, `set_community_display`, `profile_communities`, `set_community_settings` |
| `src/lib/tombstone.ts` | **pure.** Which of three states a post is in, and the marker's sentence |
| `src/lib/communityHistory.ts` | **pure.** One trail entry's sentence, per viewer arm; the unnamed form |
| `src/hooks/useCommunityHistory.ts` | the paged trail |
| `src/hooks/useCommunityModeration.ts` | remove-post, remove-member mutations (Task 4, where a removal first becomes visible) |
| `src/hooks/useAppeal.ts` | `my_moderation_action`, `file_appeal`, the decision mutations |
| `src/hooks/useAdminCommunityRead.ts` | the four mirrors, super-admin only |
| `src/hooks/useCommunitySettings.ts` | `set_community_settings`, `set_community_display` |
| `src/hooks/useProfileCommunities.ts` | `profile_communities` — what a profile may show |
| `src/components/RemovalTombstone.tsx` | the marker, in the feed and in a thread |
| `src/components/CommunityHistory.tsx` | the trail, member arm and moderator arm |
| `src/components/CommunitySettings.tsx` | the Settings group |
| `src/components/AppealPage.tsx` | `/appeal/:actionId` — file one, or read its outcome |
| `src/components/AdminCommunityReader.tsx` | a super-admin reading inside a community |
| `src/components/CommunityManage.tsx` (modify) | three groups |
| `src/components/CommunityGovernance.tsx` (modify) | the member-facing trail joins the governance panel |
| `src/components/PostCard.tsx`, `ThreadView.tsx` (modify) | the tombstone branch |
| `src/components/ModeratorQueue.tsx` (modify) | appeal items beside flags, each labelled by community |
| `src/components/NotificationItem.tsx`, `NotificationList.tsx` (modify) | three branches, three destinations |
| `src/lib/invitationCard.ts` (modify) | `GOVERNANCE_COPY` gains the removals paragraph |
| `src/types/database.ts` (modify) | the new row shapes and three event types |
| `src/lib/devMockData.ts` (modify) | fixtures for every state on a fresh clone |
| `scripts/check-write-access.mjs` (modify) | assertions **112–119**, and 111's list |
| `scripts/check-anon-read.mjs` (modify) | the removed-post absence assertion |
| `scripts/shoot-manage.mjs` (modify) | the four-way harness over History, Settings and the tombstone |

---

## Task 1: The record — a reason the table itself requires

Spec §8.4, §8.5, constraint C6. Nothing can be removed yet; this is only the shape the record has to have before anything may be.

**Files:**
- Create: `supabase/migrations/20261230000000_the_record.sql`
- Modify: `src/types/database.ts`, `scripts/check-write-access.mjs` (112)

**Interfaces:**
- Consumes: `civic_spaces.action_log`, `civic_spaces.posts`, `civic_spaces.moderation_reasons`, `civic_spaces.communities`.
- Produces:
  - `action_log.community_id uuid REFERENCES communities(id) ON DELETE SET NULL` (nullable — a platform action has no community)
  - `action_log.reason_key text REFERENCES moderation_reasons(key)` (nullable at the column, **required by CHECK for the two removal actions**)
  - `action_log.subject_named boolean` (nullable; required by CHECK for `community_remove_member`)
  - `action_log.action` CHECK widened to `('remove','dismiss','warn','suspend','community_remove_post','community_remove_member','admin_read','queue_read','appeal_upheld','appeal_rejected')`
  - `action_log.target_type` CHECK widened to `('post','reply','user','community')`
  - `posts.removed_by text`, `posts.reason_key text REFERENCES moderation_reasons(key)`
  - `notifications.event_type` CHECK gains `'moderation_removed'`, `'appeal_decided'`, `'moderation_reversed'`
  - TypeScript: `ActionLogEntry` gains `community_id`, `reason_key`, `subject_named`; `Post` gains `removed_by: string | null` and `reason_key: string | null`; `NotificationEventType` gains the three.

- [ ] **Step 1: Write the failing assertion 112 in `scripts/check-write-access.mjs`**

```js
check(
  112,
  'the TABLE refuses a reasonless removal, and records whether it named its subject',
  (() => {
    let sql = ''
    try {
      sql = readFileSync(
        new URL('../supabase/migrations/20261230000000_the_record.sql', import.meta.url),
        'utf8',
      ).replace(/^\s*--.*$/gm, '')
    } catch {
      return false
    }
    return (
      /action_log_removal_needs_a_reason/.test(sql) &&
      /action_log_member_removal_records_naming/.test(sql) &&
      /community_remove_post/.test(sql) &&
      /community_remove_member/.test(sql)
    )
  })(),
  '§2.1: a prose field nobody was forced to fill is a blank row with a timestamp, and no\n' +
    '          jury can read it. The requirement lives in a CHECK because a function is one\n' +
    '          writer and the table is every writer — including the next one.',
)
```

- [ ] **Step 2: Run the guard and watch 112 fail**

Run: `npm run check:write-access`
Expected: `FAIL 112` — the migration does not exist, so the read throws and returns false.

- [ ] **Step 3: Write the migration**

A header comment stating the three things a reader must not undo: the reason CHECK, the naming CHECK, and that `posts.is_deleted` is **left alone**. Then:

1. `ALTER TABLE civic_spaces.action_log` adding the three columns, with `COMMENT ON COLUMN` on each. `subject_named`'s comment says it is the setting **as it was at the moment of removal** and why (Review Focus 3).
2. Drop and re-add `action_log_action_check` and `action_log_target_type_check` with the widened lists. One transaction: between the two statements the column is unconstrained.
3. The two new table constraints, written so they are satisfied by every row already there:

```sql
ALTER TABLE civic_spaces.action_log
  ADD CONSTRAINT action_log_removal_needs_a_reason
  CHECK (reason_key IS NOT NULL
         OR action NOT IN ('community_remove_post', 'community_remove_member'));

ALTER TABLE civic_spaces.action_log
  ADD CONSTRAINT action_log_member_removal_records_naming
  CHECK (subject_named IS NOT NULL OR action <> 'community_remove_member');
```

4. `ALTER TABLE civic_spaces.posts` adding `removed_by` and `reason_key`, plus
   `CHECK ((removed_by IS NULL) = (reason_key IS NULL))` and
   `CHECK (removed_by IS NULL OR is_deleted)`.
   🔴 **`is_deleted` keeps its meaning and gets no backfill.** An author withdrawing their own words sets that bit and nothing else; a removal sets it *and* both new columns. Collapsing the two tells a reader a moderator acted when nobody did (§8.4).
5. Drop and re-add `notifications_event_type_check` with all eight values.
6. A `DO $verify$` block asserting: both CHECK constraints exist on `action_log`; a trial `INSERT` of a `community_remove_post` row with a NULL `reason_key` **raises** (catch it and raise if it did *not*); the same row with a reason key succeeds; `posts` holds both new columns; and the event-type CHECK contains all eight. Roll the trial rows back inside a savepoint.

- [ ] **Step 4: Rehearse against production inside a transaction**

Run the whole file through `mcp__supabase-local__execute_sql` wrapped in `BEGIN; … ROLLBACK;`. Report, as labelled counts: `action_log` row count before and after (unchanged), `posts` count where `is_deleted` (unchanged, and **0 with `removed_by` set** — the no-backfill claim, measured not assumed), and the verify block's four outcomes.
Expected: nothing migrated, every constraint in place, the reasonless insert refused.
🔴 **Do not apply.** Global Constraint 11.

- [ ] **Step 5: Extend the types**

`src/types/database.ts`: `Post` gains `removed_by: string | null` and `reason_key: string | null`; `ActionLogEntry` gains `community_id: string | null`, `reason_key: string | null`, `subject_named: boolean | null`, and its `action` union widens to the ten; `target_type` widens to the four; `NotificationEventType` gains the three new values.

⚠️ `check:write-access` **110** will now go red: it enumerates the union and requires a render branch and a tap destination for each. That is the guard working — the branches arrive in Tasks 5 and 6. Note the expected red in the commit message rather than silencing it.

- [ ] **Step 6: Run the guard and the build**

Run: `npm run check:write-access && npm run build`
Expected: `PASS 112`; `FAIL 110` with exactly the three new types named as unrendered and unroutable; build green.

- [ ] **Step 7: Commit**

`feat(20-02): the trail carries a community, a required reason, and who it named`

---

## Task 2: Removal, with a reason that reaches the person

Spec §8.4. Owns Review Focus 2.

**Files:**
- Create: `supabase/migrations/20261230000100_community_removal.sql`
- Modify: `scripts/check-write-access.mjs` (113, and 111's `GATED` list)

**Interfaces:**
- Consumes: everything Task 1 produced; `connect.caller_may_write()`; `civic_spaces.current_user_id()`.
- Produces, both `SECURITY DEFINER`, `SET search_path = ''`, revoked from `PUBLIC, anon`, granted to `authenticated`:
  - `community_remove_post(p_post_id uuid, p_reason_key text, p_reason_note text DEFAULT NULL) RETURNS uuid` — the new `action_log.id`
  - `remove_community_member(p_community_id uuid, p_user_id text, p_reason_key text, p_reason_note text DEFAULT NULL) RETURNS uuid`

- [ ] **Step 1: Write the failing assertion 113, and add both names to 111's list**

```js
check(
  113,
  'both removal functions refuse a reason that is retired or not a removal reason',
  (() => {
    let sql = ''
    try {
      sql = readFileSync(
        new URL('../supabase/migrations/20261230000100_community_removal.sql', import.meta.url),
        'utf8',
      ).replace(/^\s*--.*$/gm, '')
    } catch {
      return false
    }
    const bodies = sql.split(/CREATE OR REPLACE FUNCTION/).slice(1)
    const removers = bodies.filter((b) =>
      /^\s*civic_spaces\.(community_remove_post|remove_community_member)\b/.test(b),
    )
    return (
      removers.length === 2 &&
      removers.every((b) => /is_active/.test(b) && /applies_to/.test(b) && /'removal'/.test(b))
    )
  })(),
  "§8.7: retiring a reason is is_active = false, never a delete — so an OLD row keeps\n" +
    '          resolving while the picker stops offering it. A removal filed under a retired or\n' +
    '          flag-only key resolves to nothing on the one surface whose promise is "every\n' +
    '          removal is shown to members, with the reason".',
)
```

In the `GATED` array of assertion **111**, add `'community_remove_post'` and `'remove_community_member'`, and add this migration's filename to the list of files it reads.

- [ ] **Step 2: Run the guard and watch 113 and 111 fail**

Run: `npm run check:write-access`
Expected: `FAIL 113` (file absent) and `FAIL 111` naming both functions as not gated.

- [ ] **Step 3: Write the migration**

Each function opens with `v_caller text := civic_spaces.current_user_id();` and raises a generic `'forbidden'` for every authority failure (Global Constraint 8).

**`community_remove_post`**, in order:

1. `IF NOT connect.caller_may_write() THEN RAISE EXCEPTION 'forbidden';` — the twelfth path. This body runs with every RESTRICTIVE suspension policy skipped.
2. Resolve the post's `slice_id` and author; raise `forbidden` if it does not exist or is already removed (`removed_by IS NOT NULL`).
3. Resolve the `communities` row for that `slice_id`. The caller must hold a `community_moderators` row for it, **or** a `civic_spaces.moderators` row. Else `forbidden`.
   🔴 **No `slice_type` gate here.** C10's hazard is the engine reconciling the *roster*; it does not touch posts. Member removal gates on it below; this one must not, or EV Volunteer Team's two moderators cannot moderate their own space for a reason that does not apply to them.
4. The reason must exist, be `is_active`, and have `'removal' = ANY(applies_to)`. Else `RAISE EXCEPTION 'that reason is not available'` — **a named error, not `forbidden`**: it tells the caller nothing about anyone and it is the one thing they can fix.
5. `UPDATE civic_spaces.posts SET is_deleted = true, removed_by = v_caller, reason_key = p_reason_key WHERE id = p_post_id;`
6. Resolve any pending `flags` on that content to `'resolved'` — a removed post must not sit in the queue as well.
7. `INSERT INTO civic_spaces.action_log (...)` with `action = 'community_remove_post'`, `target_type = 'post'`, `target_id = p_post_id::text`, `community_id`, `reason_key`, `notes = p_reason_note`, `subject_named = NULL`, returning its id.
8. Insert a `moderation_removed` notification: `recipient_id` = the post's author, `actor_id` = `v_caller`, `reference_id` = the new `action_log.id::text`, `event_count = 1`, `group_window = CURRENT_DATE`.
   🔑 `reference_id` is the **action**, not the post, because the Appeal affordance files against the action and the post may be reinstated under it.

**`remove_community_member`** is the same shape with four differences:

- After authority, **the slice must be `slice_type = 'community'`**, else `RAISE EXCEPTION 'this community is still managed elsewhere'` — the same sentence and the same reason as `invite_to_community` (C10). A removal here would be silently undone on the member's next `/assign`, **after** they had been told it happened.
- 🔴 **Refuse removing the last moderator**, with `RAISE EXCEPTION 'a community must keep at least one moderator'` — the clause `remove_community_moderator` already carries. And refuse removing yourself: `leave_community` is that door.
- `DELETE FROM civic_spaces.slice_members` for that `(user_id, slice_id)` and from `community_moderators` for that `(community_id, user_id)`.
- `subject_named` is read from the community **now**: `(roster_visibility = 'members')`. Review Focus 3 — this value is the record of a setting, not a lookup through one.

Then the revokes, the grants, and a `DO $verify$` block reading `has_function_privilege('anon', …, 'EXECUTE')` back as **false** for both.

- [ ] **Step 4: Rehearse every arm on production, in one rolled-back transaction**

Create a scratch community through `create_community`, invite and accept two members, appoint a second moderator, and post. Then drive each arm and print a labelled count per arm:

| Arm | Expected |
|---|---|
| a community moderator removes a post in their own community | `posts.removed_by` set, `is_deleted` true, 1 `action_log` row, 1 notification |
| the same post again | `RAISED: forbidden` (already removed), no second log row |
| a **platform** moderator removes a post in a community they do not moderate | succeeds — §8.1's ladder |
| an ordinary member removes a post | `RAISED: forbidden` |
| a community moderator removes a post in **another** community | `RAISED: forbidden`, 0 rows written |
| removal with a key that is `is_active = false` | `RAISED: that reason is not available` — **Review Focus 2** |
| removal with a key whose `applies_to` lacks `'removal'` | `RAISED: that reason is not available` |
| removal with `p_reason_key => NULL` | raises — the CHECK, not the function |
| a **suspended** moderator removes a post | `RAISED: forbidden` (`caller_may_write`), 0 rows |
| moderator removes a member, `roster_visibility = 'anonymous'` | membership gone, `subject_named = false` |
| the same with `roster_visibility = 'members'` | `subject_named = true` |
| member removal against a `volunteer`-typed slice | `RAISED: this community is still managed elsewhere`, membership intact |
| removing the last moderator | `RAISED: a community must keep at least one moderator` |
| removing yourself | `RAISED` — a named error pointing at Leave |
| `has_function_privilege('anon', …)` ×2 | **false** |

Then `ROLLBACK` and re-read `posts`, `slice_members` and `action_log` counts to prove nothing persisted.

🔴 The cross-community refusal is §10's explicitly owed assertion — *"a community moderator cannot act outside their own community — the authorisation branch, not the UI that hides the button."* Run it as SQL with a minted viewer, never through a page.

- [ ] **Step 5: Run the guard, mutation-test 113, commit**

Run: `npm run check:write-access`
Expected: `PASS 113`, `PASS 111`. Then delete the `is_active` clause from one function, re-run, confirm 113 FAILs, restore.

`feat(20-02): removal, with a reason the function and the table both require`

---

## Task 3: Tombstones

Spec §8.4. Owns Review Focus 1 — the most likely of the five, because the data it is about is already in production.

**Files:**
- Create: `supabase/migrations/20261230000200_tombstones_in_the_feed.sql`, `src/lib/tombstone.ts`, `src/components/RemovalTombstone.tsx`
- Modify: `src/components/PostCard.tsx:79-85`, `src/components/ThreadView.tsx`, `src/lib/devMockData.ts`, `scripts/check-write-access.mjs` (114), `scripts/check-anon-read.mjs`

**Interfaces:**
- Consumes: `posts.removed_by`, `posts.reason_key` (Task 1).
- Produces:
  - `get_feed_filtered` and `get_boosted_feed_filtered` recreated, each returning `removed_by text`, `remover_name text`, `reason_label text` beside their existing columns, and each widening `AND p.is_deleted = false` to `AND (p.is_deleted = false OR p.removed_by IS NOT NULL)`.
  - `tombstoneState(post: Pick<Post, 'is_deleted' | 'removed_by'>): 'visible' | 'withdrawn' | 'removed'`
  - `tombstoneSentence(removerName: string, reasonLabel: string): string` → `` `Removed by ${removerName} — ${reasonLabel}` ``
  - `WITHDRAWN_SENTENCE = '[Post deleted]'` — today's exact string, moved, not rewritten.

- [ ] **Step 1: Write the failing assertion 114**

```js
check(
  114,
  'a post with no remover renders what it renders today — three states, not two',
  tombstoneState({ is_deleted: false, removed_by: null }) === 'visible' &&
    tombstoneState({ is_deleted: true, removed_by: null }) === 'withdrawn' &&
    tombstoneState({ is_deleted: true, removed_by: 'u1' }) === 'removed' &&
    WITHDRAWN_SENTENCE === '[Post deleted]',
  '§8.4: an author withdrawing their own words is not a tombstone, and posts removed\n' +
    '          BEFORE this shipped carry no actor and no reason — a marker drawn from those\n' +
    '          columns would render an accusation with a blank subject. There is NO BACKFILL,\n' +
    '          so the null case is live data on the first page load.',
)
```

Import `tombstoneState` and `WITHDRAWN_SENTENCE` from `../src/lib/tombstone.ts` beside the existing imports.

🔴 A module-not-found crashes the whole guard run, so write the module first with the real signatures and bodies that `throw new Error('not implemented')`, re-run, and confirm 114 fails at its own call site. Plan 1 and plan 2 both hit this at their Task 1.

- [ ] **Step 2: Run the guard and watch 114 fail**

Run: `npm run check:write-access`
Expected: `FAIL 114`.

- [ ] **Step 3: Implement `src/lib/tombstone.ts`**

Three states from two nullable fields, and nothing else in the module. A docblock saying that `'withdrawn'` is **today's behaviour preserved**, not a new state, and that the `'removed'` branch is unreachable for every row written before `20261230000000`.

- [ ] **Step 4: Write the migration**

`CREATE OR REPLACE FUNCTION` will not change a return type, so each of the two is `DROP FUNCTION … ;` then `CREATE`. Both stay `SECURITY INVOKER` — RLS is what scopes them to the caller's slices and must keep doing so.

Each gains three columns: `removed_by`, `remover_name` (LEFT JOIN `connected_profiles`, `display_name` — a column `authenticated` may read, C4) and `reason_label` (LEFT JOIN `moderation_reasons`, which `authenticated` may SELECT).
🔑 **Join `moderation_reasons` without filtering `is_active`.** A retired reason must still resolve for a row filed under it (§8.7) — this is the resolver, not the picker.

🔴 **The three public RPCs are NOT touched.** `get_public_feed`, `get_public_post` and `get_public_replies` go on filtering `is_deleted = false`. Chris, 2026-12-29: *"members-only tombstones for now."* Opening it later is a change to three functions; going the other way would mean un-publishing a moderator's name from the open internet, which cannot be done.

Verify block: both functions exist with the three new columns; a removed post is returned to a member of that slice; the same post is **absent** from `get_public_feed` for a NULL viewer.

- [ ] **Step 5: Add the `check:anon-read` assertion**

In `scripts/check-anon-read.mjs`, in the catalog section beside 3a, add an assertion that reads `pg_proc.prosrc` for the three public RPCs and requires each to still contain `is_deleted = false`. Label it so the failure explains itself:

> *members-only tombstones are a DECISION (spec §8.4), and a decision nothing guards is a default waiting to be changed by someone who never read the document. If this is failing because tombstones were deliberately opened to the public, that is a change to this guard and to the spec, in that order.*

Add a second arm that is live rather than textual: if the anon feed returns any post, assert none of them carries a `removed_by` field at all — the public projection must not have grown the column.

- [ ] **Step 6: Render it**

`RemovalTombstone.tsx` takes `{ removerName, reasonLabel }` and renders the marker — a bordered block in the feed's own vocabulary (`rounded-xl`, `border-gray-200 dark:border-white/[0.06]`), the sentence from `tombstoneSentence`, and nothing clickable. 🔴 **Light and dark, desktop and mobile.** No `opacity` on a group containing text.

`PostCard.tsx`: replace the `if (post.is_deleted)` branch with a `switch` on `tombstoneState(post)` — `'withdrawn'` keeps today's markup and today's string byte for byte, `'removed'` renders `<RemovalTombstone>`.

`ThreadView.tsx`: the same branch for the thread's root post. `useThread` reads `.select('*')`, so both columns already arrive — no hook change.

⛔ **`ReplyCard` is NOT changed.** `community_remove_post` takes a post; replies have no `removed_by` column and `mod_action`'s reply branch sets only `is_deleted`. A reply removal rendering a tombstone with a blank actor is Review Focus 1 one table over. Say so in a comment where someone will look for it.

- [ ] **Step 7: Fixtures**

`devMockData.ts` gains **three** posts in the live community fixture: one normal, one `is_deleted` with no remover, one removed with a remover and a reason. All three states visible on a fresh clone with no `.env.local`; the second is the one a screenshot proves nothing about unless it is there.

- [ ] **Step 8: Rehearse, run everything, commit**

Rehearse the migration rolled back as in Task 2, reporting: a removed post present for a member, absent for anon, and the count of production posts with `is_deleted AND removed_by IS NULL` (every one of them — these are the rows that must render unchanged).

Run: `npm run check:write-access && npm run build`
Expected: `PASS 114`; build green.

`feat(20-02): tombstones — an authority taking words down is not an author withdrawing them`

---

## Task 4: The History, the unnaming, and the control that writes to it

Spec §8.4's surface table, §8.1's People and History groups, §8.5's collapse. Owns Review Focus 3 and 4, and gives Task 2's two functions their first caller.

**Files:**
- Create: `supabase/migrations/20261230000300_community_history.sql`, `src/lib/communityHistory.ts`, `src/hooks/useCommunityHistory.ts`, `src/hooks/useCommunityModeration.ts`, `src/components/CommunityHistory.tsx`
- Modify: `src/components/CommunityManage.tsx`, `src/components/CommunityPeople.tsx`, `src/components/CommunityGovernance.tsx`, `src/components/PostCard.tsx`, `src/lib/invitationCard.ts`, `src/lib/devMockData.ts`, `scripts/check-write-access.mjs` (115, 116, 117)

**Interfaces:**
- Consumes: `action_log` (Task 1), `community_remove_post` / `remove_community_member` (Task 2), `useModerationReasons('removal')` (plan 1).
- Produces:
  - `community_history(p_community_id uuid, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0) RETURNS TABLE (entry_id uuid, action text, actor_name text, subject_name text, reason_label text, reason_note text, created_at timestamptz, viewer_is_moderator boolean, fetched integer)`
  - `type HistoryLine = Pick<HistoryEntry, 'action' | 'actorName' | 'subjectName' | 'reasonLabel' | 'reasonNote' | 'viewerIsModerator'>` and `historyLine(entry: HistoryLine): string` — a `Pick`, not the whole row, so the guard can build one by hand without inventing an id and a timestamp that decide nothing
  - `HistoryEntry = { entryId, action, actorName, subjectName: string | null, reasonLabel: string | null, reasonNote: string | null, createdAt, viewerIsModerator }`
  - `useCommunityHistory(communityId, userId)` → `useInfiniteQuery`, `HISTORY_PAGE_LIMIT = 50`, `getNextPageParam: (lastPage, allPages) => lastPage.fetched < HISTORY_PAGE_LIMIT ? undefined : allPages.length * HISTORY_PAGE_LIMIT`
  - `useCommunityModeration(communityId)` → `{ removePost, removeMember }`, each a `useMutation` calling its RPC and invalidating `['community-history', communityId]`, `['community-roster', communityId]`, `['boosted-feed']` and `['feed']`

- [ ] **Step 1: Write the failing assertions 115, 116, 117**

```js
check(
  115,
  'a member-facing removal entry names nobody; the moderator arm names them',
  historyLine({ action: 'community_remove_member', actorName: 'Ada', subjectName: null,
                reasonLabel: 'Harassment', reasonNote: null, viewerIsModerator: false })
    === 'Ada removed a member — Harassment' &&
  historyLine({ action: 'community_remove_member', actorName: 'Ada', subjectName: 'Grace',
                reasonLabel: 'Harassment', reasonNote: null, viewerIsModerator: true })
    === 'Ada removed Grace — Harassment',
  '§8.4: named where roster_visibility = "members", unnamed where it is "anonymous".\n' +
    '          For a lurker who never posted, the announcement is the ONLY thing that ever\n' +
    '          revealed they were in the room, and it arrives on their way out.',
)

check(
  116,
  'the SERVER withholds the name; the client is only the second half of it',
  (() => {
    let sql = ''
    try {
      sql = readFileSync(
        new URL('../supabase/migrations/20261230000300_community_history.sql', import.meta.url),
        'utf8',
      ).replace(/^\s*--.*$/gm, '')
    } catch {
      return false
    }
    // The name must be nulled inside the SELECT, under a predicate naming the
    // stored flag — never returned and rendered conditionally.
    return /subject_named/.test(sql) && /CASE\s+WHEN[\s\S]{0,400}subject_named[\s\S]{0,200}END/i.test(sql)
  })(),
  'a client that receives the name and declines to paint it has already leaked it to\n' +
    '          anyone with a network tab. 115 pins the sentence; this pins the payload.',
)

check(
  117,
  'useCommunityHistory pages on what the query READ, not on what the collapse left',
  // historySrc is the text of src/hooks/useCommunityHistory.ts, read beside the
  // other sources at the top of this block — the shape assertions 100/101 and
  // 108/109 already use, with their CONTROL: an empty file passes vacuously.
  /fetched/.test(historySrc) && !/getNextPageParam[\s\S]{0,200}rows\.length/.test(historySrc) &&
    /useInfiniteQuery/.test(historySrc),
  'check:write-access 85, with a COLLAPSE instead of a filter: fifty rows read, twelve\n' +
    '          rendered after collapsing an admin\'s reads, and "a short page is the last page"\n' +
    '          stops the trail at the first busy day.',
)
```

- [ ] **Step 2: Run the guard and watch all three fail**

Run: `npm run check:write-access`
Expected: `FAIL 115`, `FAIL 116`, `FAIL 117`.

- [ ] **Step 3: Implement `src/lib/communityHistory.ts`**

One exported function and the sentence table it needs. Four actions render: `community_remove_post`, `community_remove_member`, `appeal_upheld`, and the collapsed admin read. The reason label is appended with an em dash where there is one; `reasonNote` renders beneath, not inside the sentence.

🔴 **The reversal sentence has to read sensibly to a member, not to us** (§8.4): *"EV reinstated a member Ada removed — <reason>"*, never a status code. It is the highest-power act in this design and therefore the most visible.

⚠️ `subjectName: null` on a `community_remove_member` entry renders *"a member"*. It must never render `"null"`, `"undefined"` or an empty gap — assert that path explicitly, because it is the one the guard's first arm covers and the one a template literal silently breaks.

- [ ] **Step 4: Write the migration**

`community_history`, `SECURITY DEFINER`, `SET search_path = ''`:

1. Resolve the community's `slice_id`. Authority: a member of that slice, a `community_moderators` row for it, a `civic_spaces.moderators` row, or `is_super_admin`. Else `forbidden`.
2. `v_privileged boolean` := moderator of this community, or platform moderator, or super-admin.
3. One CTE reads the page: `action_log` rows for this `community_id`, ordered `created_at DESC, id DESC`, `LIMIT p_limit OFFSET p_offset`.
4. A second CTE collapses `admin_read` and `queue_read` with `DISTINCT ON (moderator_id, (created_at AT TIME ZONE 'UTC')::date)` **when `NOT v_privileged`**; the super-admin console wants the ungrouped rows and gets them through `admin_action_trail` (Task 7), so this function collapses for everyone it serves.
5. The projection: `actor_name` from `connected_profiles.display_name`; `subject_name` as
   `CASE WHEN v_privileged OR al.subject_named THEN <name> ELSE NULL END`;
   `reason_label` from `moderation_reasons` **unfiltered by `is_active`**; `reason_note` from `notes`.
6. `fetched` = `(SELECT count(*) FROM page)` — the paged read's own count, before the collapse. Review Focus 4.

Revoke, grant, and the `has_function_privilege` readback.

- [ ] **Step 5: The hook, the component, and the two places it mounts**

`useCommunityHistory` — `useInfiniteQuery`, query key `['community-history', communityId]`, a fixture branch on `!import.meta.env.VITE_SUPABASE_URL && isSyntheticUserId(userId)`.

`CommunityHistory.tsx` renders the list with `react-loading-skeleton` matching `FeedSkeleton`, an explicit empty state, and a "Load more" that calls `fetchNextPage`.

It mounts **twice, with no prop deciding what it shows**: as the History group in `CommunityManage`, and inside `CommunityGovernance` beneath `HowCommunitiesWorkSection`. The difference between the two renderings comes from the server's answer to who is asking — §8.1's *"the same surface the community's own members see; the moderator's view adds the controls, not the facts."*

`CommunityManage.tsx` becomes three groups behind a segmented control — People · Settings · History — with People first and selected. Settings renders Task 8's component; until that lands it renders nothing and the control shows two.

`GOVERNANCE_COPY` in `invitationCard.ts` gains a `removals` paragraph: what a moderator can remove, that every removal is shown here with its reason, and that a member removed from a community is told and may appeal. 🔑 It reuses `CARD_COPY.moderationBullets` the way `GOVERNANCE_COPY.moderation` already does, so there stays exactly one copy of what a moderator can do. It is **not** pinned by assertion 102: 102 holds the terms people accepted on, and this paragraph explains a surface rather than setting a term.

- [ ] **Step 6: The control that writes to it**

`useCommunityModeration.ts`, two mutations, the signature in the Interfaces block. ⚠️ Neither calls `noteWriteError` — these raise named errors rather than a `42501` from RLS, and latching the composer shut page-wide because a moderator clicked Remove on the one member they may not remove is a worse answer than a toast. `useCommunityAdmin` records that reasoning and this follows it.

Two surfaces, both gated on `community.isModerator` and both refused server-side regardless:

- **Remove a member** — a row action in `CommunityPeople`'s roster. The confirm step carries a **required** reason picker, from `useModerationReasons('removal')`, and an optional note; Remove is disabled until a reason is chosen. 🔴 **The A1 gate renders here too**: where the community's slice is not `slice_type = 'community'`, it is disabled and explained with `managedElsewhereNotice(community.name)` — the sentence plan 2 already wrote, and the server refuses the call anyway.
- **Remove a post** — an item in `PostCard`'s existing menu, shown only inside a community the viewer moderates and only on a post that is not their own (the author's own Delete is a different act and stays where it is). Same required picker.

🔑 **The confirm step states that the author will be told, with this reason, and may appeal.** The invitation card promised exactly that; a moderator who does not know it is true will write a reason they would not have written.

- [ ] **Step 7: Fixtures for every arm**

`devMockData.ts` gains a `MOCK_HISTORY` of **at least 51 entries** — one past `HISTORY_PAGE_LIMIT`, the same reason the roster fixture is 51 — including: a named member removal, an unnamed one, a post removal, a reversal, and **three admin reads by one admin on one day plus one on another**, so the collapse is visible and so is its boundary.
🔴 The 51st entry is the assertion. A 50-entry fixture passes whether or not paging works.

- [ ] **Step 8: Rehearse, run everything, commit**

Rehearse rolled back, driving `community_history` as: an ordinary member of an `anonymous` community (subject names **NULL in the payload**, measured on the returned rows, not on the screen), a member of a `members` community (names present), a community moderator (names present either way), a non-member (`forbidden`), and twice in one transaction (no `42P07` — plan 1's `CREATE TEMP TABLE` mistake). Then **flip `roster_visibility` to `members` and re-read**: the anonymous-era entry must **still** be unnamed. That is Review Focus 3 and it is the one new leak this design could introduce.

Run: `npm run check:write-access && npm run build`
Expected: `PASS 115`, `PASS 116`, `PASS 117`; build green.

`feat(20-02): the community's History — one trail, and a name a setting cannot retroactively publish`

---

## Task 5: Appeals — filing one, and the queue that holds it

Spec §8.4's appeal path, §8.5's labelled-and-logged queue. Owns Review Focus 5's first half.

**Files:**
- Create: `supabase/migrations/20261230000400_appeals.sql`, `src/hooks/useAppeal.ts`, `src/components/AppealPage.tsx`
- Modify: `src/components/ModeratorQueue.tsx`, `src/components/NotificationItem.tsx`, `src/components/NotificationList.tsx`, `src/App.tsx`, `src/types/database.ts`, `src/lib/devMockData.ts`, `scripts/check-write-access.mjs` (118, 111's list)

**Interfaces:**
- Consumes: `action_log` (Task 1), the removal functions (Task 2).
- Produces:
  - table `civic_spaces.appeals (id uuid PK, action_log_id uuid NOT NULL UNIQUE REFERENCES action_log(id) ON DELETE CASCADE, appellant_id text NOT NULL, statement text, status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','upheld','rejected')), decided_by text, decided_at timestamptz, decision_note text, created_at timestamptz NOT NULL DEFAULT now())`
  - `file_appeal(p_action_log_id uuid, p_statement text) RETURNS uuid`
  - `my_moderation_action(p_action_log_id uuid) RETURNS TABLE (entry_id uuid, action text, community_name text, reason_label text, reason_note text, created_at timestamptz, appeal_status text, decision_note text)`
  - `get_mod_queue(p_status text, p_category text)` **v3** — gains `item_type text ('flag' | 'appeal')`, `appeal_id uuid`, `community_id uuid`, `community_name text`, `appellant_name text`, `appeal_statement text`, `reason_label text`; becomes `VOLATILE` and logs its own reads.
  - TypeScript: `ModQueueItem` gains those fields as optional; `Appeal` interface.

- [ ] **Step 1: Write the failing assertion 118, and extend 111**

```js
check(
  118,
  'one appeal per action, and the queue says which community an item came from',
  (() => {
    let sql = ''
    try {
      sql = readFileSync(
        new URL('../supabase/migrations/20261230000400_appeals.sql', import.meta.url),
        'utf8',
      ).replace(/^\s*--.*$/gm, '')
    } catch {
      return false
    }
    const unique = /action_log_id[^,\n]*\bUNIQUE\b/i.test(sql) || /UNIQUE\s*\(\s*action_log_id\s*\)/i.test(sql)
    const labelled = /community_name/.test(sql) && /item_type/.test(sql)
    const logged = /queue_read/.test(sql)
    return unique && labelled && logged
  })(),
  '§8.5: a flagged post inside a private community ALREADY surfaces its body to any\n' +
    '          platform moderator, unlogged and unlabelled — C7 measured it. The fix is not to\n' +
    '          restrict the queue (Chris put flags with platform moderators on purpose); it is\n' +
    '          to label the item and log the read, or the card\'s "EV admins" is true and\n' +
    '          anti-goal 3 is false at the same time.',
)
```

Add `'file_appeal'` to 111's `GATED` list and this file to the migrations it reads.

⚠️ `get_mod_queue` is **not** added to that list, and the reason is the same as `leave_community`'s: reading a queue is not a power over anyone, and a suspended moderator who can still *see* the queue but cannot act in it is the correct shape. `mod_action` already carries the gate on the acting half.

- [ ] **Step 2: Run the guard and watch 118 and 111 fail**

Run: `npm run check:write-access`
Expected: `FAIL 118`, `FAIL 111`.

- [ ] **Step 3: Write the migration**

1. The table, with `UNIQUE (action_log_id)` on the column itself. RLS enabled; **one** policy, `appeals_select_own` `FOR SELECT TO authenticated USING (appellant_id = civic_spaces.current_user_id())`. No write policy at all — the `slice_members` pattern. `REVOKE ALL … FROM PUBLIC, anon; GRANT SELECT … TO authenticated;`
2. **`file_appeal`** — DEFINER. `connect.caller_may_write()`; the caller must be the **subject** of that action (the post's author for `community_remove_post`, `target_id` for `community_remove_member`); the action must be one of the two removals; `INSERT`, returning the id. A duplicate raises on the UNIQUE, which is the correct answer — **Review Focus 5**. An appeal against an action already `appeal_upheld` raises `'that removal has already been reversed'`.
3. **`my_moderation_action`** — DEFINER. 🔴 **This exists because `action_log_select_moderator` means a removed member cannot read their own removal row.** Without it the appeal page would have nothing to show the person it is for. It returns one row, only where the caller is that action's subject, and only for the two removal actions.
4. **`get_mod_queue` v3.** `DROP FUNCTION civic_spaces.get_mod_queue(text, text);` then recreate as a `UNION ALL` of two arms over a common column list: the existing flag arm, labelled `item_type = 'flag'`, now joined to `slices` → `communities` for `community_id` / `community_name` (NULL for a geographic slice); and an appeal arm over `appeals` where `status = 'pending'`, joined to its `action_log` row for the reason and community. Ordered flags-by-priority first, then appeals oldest-first.
   It becomes **`VOLATILE`**, and before returning it writes one `action_log` row per distinct community in the result set, `action = 'queue_read'`, `target_type = 'community'`, guarded by
   `IF NOT EXISTS (SELECT 1 FROM civic_spaces.action_log WHERE moderator_id = v_caller AND action = 'queue_read' AND target_id = c.id::text AND created_at >= date_trunc('day', now()))`.
   🔑 Once per moderator per community per day, not once per call: `useModQueue` polls every 30 seconds. Two concurrent polls racing that `IF NOT EXISTS` write two rows; a duplicate log line is harmless and a unique index on a `now()`-derived expression is not immutable.
   ⛔ **The authority check does not change.** `is_moderator()` or raise `forbidden`, exactly as before.

Then the revokes, the grants and the readback for all three.

- [ ] **Step 4: Rehearse, rolled back**

| Arm | Expected |
|---|---|
| the removed member files an appeal | 1 row, `pending` |
| the same person files again | raises on the UNIQUE — **Review Focus 5** |
| a third party files against that action | `RAISED: forbidden` |
| an appeal against a `dismiss` action | `RAISED: forbidden` |
| `my_moderation_action` as the subject | 1 row with the reason label |
| `my_moderation_action` as anyone else | 0 rows |
| `get_mod_queue` as a platform moderator | flags **and** the appeal, each carrying `community_name` |
| `get_mod_queue` twice in the same minute | exactly **one** `queue_read` row per community |
| `get_mod_queue` as a non-moderator | `RAISED: forbidden`, **0** `queue_read` rows |
| `has_function_privilege('anon', …)` ×3 | **false** |

- [ ] **Step 5: The surfaces**

`useAppeal.ts`: `useModerationAction(actionId)` reads `my_moderation_action`; `useFileAppeal()` mutates. ⚠️ Neither calls `noteWriteError` — these raise named errors rather than a `42501` from RLS, and latching the whole page shut because someone appealed twice is a worse answer than the toast (the reasoning `useCommunityAdmin` already records).

`AppealPage.tsx` at `/appeal/:actionId`, shell hidden, joining `isAdminRoute` / `isInvitationsRoute` in `App.tsx`'s condition. It states what was removed and why, takes a statement, and files. Once an appeal exists it shows its status and, when decided, the decision note. 🔴 **It must not name the moderator to a member who could not already see it** — it renders what `my_moderation_action` returns and nothing it joined itself.

`NotificationItem.tsx` + `NotificationList.tsx`: branches and destinations for `moderation_removed` (→ `/appeal/<reference_id>`), `appeal_decided` (→ the same) and `moderation_reversed` (→ the community's History). `check:write-access` **110** goes green here; it has been red since Task 1 on purpose.

`ModeratorQueue.tsx`: render an appeal item beside a flag — the appellant, their statement, the original reason, and **the community's name from the row**. Uphold and Reject arrive in Task 6; until then the appeal item renders read-only, and says so.

- [ ] **Step 6: Fixtures, guards, build, commit**

🔴 **`useModQueue` has no fixture branch at all today** — the queue is unreachable on a fresh clone, which is why nobody has ever looked at it without `.env.local`. Add one keyed on `isSyntheticUserId(userId)`, the pattern every other hook in `src/hooks` follows, returning a `MOCK_MOD_QUEUE` of one flag from a geographic slice (no community label), one flag from a community (labelled) and one pending appeal. The hook takes `userId` for this — `useModQueue(userId, filters)` — and `ModeratorQueue` already holds it one component up. `MOCK_MODERATION_ACTION` backs the appeal page in both of its states, filed and decided.

Run: `npm run check:write-access && npm run build`
Expected: `PASS 118`, `PASS 111`, **`PASS 110`**; build green.

`feat(20-02): appeals — filed by the person it happened to, into the queue we already have`

---

## Task 6: Upholding an appeal reverses the removal

Spec §8.4's answered question 3. Owns Review Focus 5's second half, and the **one deliberate crossing** in this design.

**Files:**
- Create: `supabase/migrations/20261230000500_appeal_decisions.sql`
- Modify: `src/hooks/useAppeal.ts`, `src/components/ModeratorQueue.tsx`, `scripts/check-write-access.mjs` (119, 111's list)

**Interfaces:**
- Produces, both DEFINER, revoked from `PUBLIC, anon`:
  - `uphold_appeal(p_appeal_id uuid, p_reason_note text) RETURNS void`
  - `reject_appeal(p_appeal_id uuid, p_reason_note text) RETURNS void`

- [ ] **Step 1: Write the failing assertion 119, and extend 111**

```js
check(
  119,
  'uphold_appeal authorises on the PLATFORM tier, never on community moderation',
  (() => {
    let sql = ''
    try {
      sql = readFileSync(
        new URL('../supabase/migrations/20261230000500_appeal_decisions.sql', import.meta.url),
        'utf8',
      ).replace(/^\s*--.*$/gm, '')
    } catch {
      return false
    }
    const bodies = sql.split(/CREATE OR REPLACE FUNCTION/).slice(1)
    const deciders = bodies.filter((b) => /^\s*civic_spaces\.(uphold_appeal|reject_appeal)\b/.test(b))
    return (
      deciders.length === 2 &&
      deciders.every((b) => /civic_spaces\.moderators/.test(b) && !/community_moderators/.test(b))
    )
  })(),
  '§8.4: this is a platform moderator WRITING INTO A COMMUNITY THEY DO NOT MODERATE —\n' +
    '          the one place community scope is deliberately crossed. A community_moderators\n' +
    '          clause here would either widen it to the wrong people or narrow it to nobody.\n' +
    '          Test the branch directly, both ways; a UI that hides the button is not the gate.',
)
```

Add both names to 111's `GATED` list and this file to its migrations.

- [ ] **Step 2: Run the guard and watch 119 and 111 fail**

Run: `npm run check:write-access`
Expected: `FAIL 119`, `FAIL 111`.

- [ ] **Step 3: Write the migration**

**`uphold_appeal`**, one transaction by construction:

1. `connect.caller_may_write()`, else `forbidden`.
2. The caller holds a `civic_spaces.moderators` row. Else `forbidden`. 🔴 **No community clause.** A platform moderator decides appeals anywhere; a community moderator decides none, including their own community's — being able to review your own removal is not review.
3. The transition is one statement, with `status = 'pending'` **in the UPDATE's own WHERE clause**, returning the `action_log_id`; a NULL return raises `forbidden`. Two concurrent upholds both pass a prior `SELECT`; only one can win this. (`accept_community_invite` set this precedent in plan 2.)
4. Reverse, branching on the original action:
   - `community_remove_post` → `UPDATE posts SET is_deleted = false, removed_by = NULL, reason_key = NULL`.
   - `community_remove_member` → re-insert `slice_members` with `ON CONFLICT DO NOTHING`. ⛔ **Moderatorship is not restored.** A removal took a membership; restoring a role nobody appealed is a decision for the community.
5. Write an `action_log` row, `action = 'appeal_upheld'`, carrying the same `community_id`, the original `reason_key`, and `notes = p_reason_note`. 🔑 Required by the CHECK? No — the CHECK names only the two removals; the reason is carried because the History entry has to read as a sentence either way.
6. **Two notifications, and neither is optional:** `appeal_decided` to the appellant, and `moderation_reversed` to **the moderator who made the original removal** — *"being reversed without being told is the thing that makes a moderator stop trusting the system they are volunteering inside."*

**`reject_appeal`** is the same shape with no reversal and one notification (`appeal_decided` to the appellant). It writes `appeal_rejected` to the trail.

- [ ] **Step 4: Rehearse, rolled back — both directions of the crossing**

| Arm | Expected |
|---|---|
| a platform moderator upholds an appeal in a community they do **not** moderate | membership restored / post restored; 1 `appeal_upheld` row; **2** notifications |
| the **community's own** moderator calls `uphold_appeal` | `RAISED: forbidden` — the other direction, and the one a hidden button would hide |
| an ordinary member calls it | `RAISED: forbidden` |
| a **suspended** platform moderator calls it | `RAISED: forbidden` |
| upholding the same appeal twice | second call `RAISED: forbidden`; `slice_members` count unchanged — **Review Focus 5** |
| upholding a `rejected` appeal | `RAISED: forbidden` |
| `community_history` after an uphold, read as an ordinary member | the reversal entry is present and **named** |
| `has_function_privilege('anon', …)` ×2 | **false** |

🔴 Both directions, run as SQL with minted viewers. This is §10's named item and the spec's own instruction: *"Test that branch directly; a UI that hides the button is not the gate."*

- [ ] **Step 5: Wire the queue's two buttons**

`useAppeal.ts` gains `uphold` and `reject` mutations, invalidating `['mod-queue']`, `['community-history']`, `['feed']`, `['boosted-feed']` and `['community-roster']`.

In `ModeratorQueue.tsx`, the appeal item's actions become Uphold and Reject, each requiring a note before it will submit — the same rule as a removal, pointed upward. 🔴 Uphold's confirm states plainly that it **overrules the moderator and tells them so**; §2's fourth consequence is only true if the person using it knows it.

- [ ] **Step 6: Run everything, commit**

Run: `npm run check:write-access && npm run build && npm run check:composition`
Expected: `PASS 119`, `PASS 111`; green.

`feat(20-02): an upheld appeal reinstates, restores and overrules — and says so to both sides`

---

## Task 7: Admin reach, logged

Spec §8.5. The largest single call in the design (§11.16) and the one most worth overturning if the row shapes stop matching.

**Files:**
- Create: `supabase/migrations/20261230000600_admin_reach.sql`, `src/hooks/useAdminCommunityRead.ts`, `src/components/AdminCommunityReader.tsx`
- Modify: `src/components/AdminConsole.tsx`, `scripts/check-write-access.mjs` (120)

**Interfaces:**
- Produces, all DEFINER, **super-admin only**, revoked from `PUBLIC, anon`:
  - `admin_community_feed(p_community_id uuid, p_limit integer DEFAULT 20, p_cursor_at timestamptz DEFAULT NULL, p_cursor_id uuid DEFAULT NULL)` — the columns of `get_public_feed`, plus `removed_by`, `remover_name`, `reason_label`
  - `admin_community_post(p_post_id uuid)` — the columns of `get_public_post`, plus the same three
  - `admin_community_replies(p_post_id uuid, p_limit integer DEFAULT 50, p_cursor_at timestamptz DEFAULT NULL, p_cursor_id uuid DEFAULT NULL)` — the columns of `get_public_replies`
  - `admin_community_roster(p_community_id uuid, p_search text DEFAULT NULL, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)` — the columns of `community_roster`
  - `admin_action_trail(p_community_id uuid DEFAULT NULL, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)` — the **ungrouped** rows
  - `appoint_platform_moderator(p_user_id text, p_is_super_admin boolean DEFAULT false) RETURNS void` and `remove_platform_moderator(p_user_id text) RETURNS void`

- [ ] **Step 1: Write the failing assertion 120**

```js
check(
  120,
  'every admin reach function writes its own trail row',
  (() => {
    let sql = ''
    try {
      sql = readFileSync(
        new URL('../supabase/migrations/20261230000600_admin_reach.sql', import.meta.url),
        'utf8',
      ).replace(/^\s*--.*$/gm, '')
    } catch {
      return false
    }
    const MIRRORS = ['admin_community_feed', 'admin_community_post',
                     'admin_community_replies', 'admin_community_roster']
    const bodies = sql.split(/CREATE OR REPLACE FUNCTION/).slice(1)
    return MIRRORS.every((name) => {
      const body = bodies.find((b) => new RegExp(`^\\s*civic_spaces\\.${name}\\b`).test(b))
      return !!body && /INSERT INTO civic_spaces\.action_log/.test(body) && /is_super_admin/.test(body)
    })
  })(),
  'anti-goal 3: "an admin read that leaves no trace". The log is what makes the reach\n' +
    '          legitimate rather than merely available — and it protects the admin as much as\n' +
    '          the member. A STABLE mirror cannot write, so each of these must be VOLATILE;\n' +
    '          if one of them is quietly marked STABLE this assertion is the only thing that\n' +
    '          notices.',
)
```

Add `'appoint_platform_moderator'` and `'remove_platform_moderator'` to 111's `GATED` list and this file to the migrations it reads. ⚠️ The four mirrors are **not** added: reading is not a power over anyone, and a suspended super-admin still being able to look is the correct shape — the same judgement `leave_community` and `get_mod_queue` carry.

- [ ] **Step 2: Run it and watch 120 and 111 fail**

Run: `npm run check:write-access`
Expected: `FAIL 120`, `FAIL 111`.

- [ ] **Step 3: Write the migration**

Each mirror: `SECURITY DEFINER`, `SET search_path = ''`, **`VOLATILE`** (it writes), and in order — raise `forbidden` unless the caller's `civic_spaces.moderators` row has `is_super_admin`; insert one `action_log` row (`action = 'admin_read'`, `target_type = 'community'`, `target_id = <community id>::text`, `community_id`); then `RETURN QUERY` the rows.

🔴 **One row per call, every row kept.** §8.5: the Council reads the trail and a gap in it is what an audit cannot recover. The collapse is `community_history`'s and is display-only (Task 4); `admin_action_trail` returns the rows uncollapsed.

🔑 **Return the shapes the existing hooks already map**, so `PostCard`, `ReplyCard` and `ThreadView` are reused unchanged. 🔴 **If that stops being true while you build this, stop and say so** — the spec names it as the signal that call §11.16 was wrong, and a second copy of the forum is the phase design's own anti-goal.

⛔ **Do not widen `posts_select_slice_member` or any sibling-shard policy with a super-admin arm**, and do not write the admin a `slice_members` row. Both were considered and rejected in §8.5: the first puts a new arm in the read path of every slice in the app four weeks after a `USING (true)` on `slices` published a community's existence to every signed-in account; the second makes the admin indistinguishable from a member in the roster, the count and the feed — the one reach we promised to make legible becomes the one that is invisible by construction.

`admin_action_trail` takes a nullable `p_community_id` (NULL = every community), returns `fetched`, and is super-admin only.

**`appoint_platform_moderator` and `remove_platform_moderator`** — the last power §8.1 lists for this console, and the one plan 2 deliberately left here (*"that rule governs `civic_spaces.moderators`, which is the platform tier, and nothing in this plan writes that table"*).

- 🔴 **Only a platform moderator may create another platform moderator** — Chris's rule, 12-10 §5.8. Writing `is_super_admin = true` is **super-admin only**: a platform moderator may not promote themselves or anyone else into the tier that can read inside every community.
- `connect.caller_may_write()`, and the generic `forbidden`.
- 🔴 **Refuse removing the last super-admin.** `RAISE EXCEPTION 'the platform must keep at least one super-admin'` — a named error, the clause `remove_community_moderator` already carries one table over. Nothing in this schema can repair that state from inside the product.
- ⚠️ This is the grant that carries **platform-wide suspend** through `mod_action`, not only appeals (§12.1). The confirm step says so, in the step itself and not a tooltip.
- ⛔ **Never `INSERT … SELECT FROM public.admin_users`.** `check:write-access` **98** fails on it, and §12.1 is why: a row there means *an admin of something at EV*, and one was added for an unrelated product on 2026-11-30. The console appoints a named account a human chose, one at a time.

- [ ] **Step 4: Rehearse, rolled back**

| Arm | Expected |
|---|---|
| the super-admin opens a community's feed | rows returned; **+1** `action_log` row with `action = 'admin_read'` |
| the same call again | rows returned; **+1 more** — every row kept |
| a **platform moderator** who is not super-admin | `RAISED: forbidden`; **0** new log rows |
| an ordinary member | `RAISED: forbidden`; 0 new log rows |
| `community_history` read as a member, after four reads by one admin in one day | **one** collapsed entry |
| `admin_action_trail` for the same period | **four** rows |
| a platform moderator appoints another platform moderator | succeeds, `is_super_admin = false` |
| the same caller passes `p_is_super_admin => true` | `RAISED: forbidden` |
| a community moderator appoints a platform moderator | `RAISED: forbidden` |
| removing the only super-admin | `RAISED: the platform must keep at least one super-admin` |
| `has_function_privilege('anon', …)` ×7 | **false** |

- [ ] **Step 5: The console surface**

`useAdminCommunityRead.ts` wraps the four, each `enabled` only when a community is open — 🔴 **never prefetched**, because a fetch is a read and a read is a log row. A hook that warms the cache on hover writes the trail on hover.

`AdminCommunityReader.tsx`: opened from a row in `AdminConsole`'s list, it states **before anything loads** that opening this records a row, then renders the feed and roster with the existing cards. The statement is not a confirm dialog to click past; it is the page's first line. It also carries that community's **settings** — §8.1 lists per-community settings on this console, and `set_community_settings` (Task 8) already admits a super-admin, so this surface mounts Task 8's `CommunitySettings` component rather than growing a second one.

`AdminConsole.tsx` gains a **platform moderators** section beside the community list: the current rows, Appoint (through `useMemberSearch` — **do not add a second member search**), Remove, and the super-admin checkbox rendered only for a super-admin. The cross-community trail from `admin_action_trail` goes here too, paginated on `fetched`.

- [ ] **Step 6: Guards, build, four-way shots, commit**

Run: `npm run check:write-access && npm run build && npm run shoot:admin`
Expected: `PASS 120`, `PASS 111`; green. 🔴 **Look at the images** — a clean run only proves they decoded. The harness must set the `ev_theme` cookie and assert `documentElement.classList.contains('dark')` matches what it asked for; Playwright's `colorScheme` option does nothing here.

`feat(20-02): a super-admin reads inside a community, and the reading is on the record`

---

## Task 8: Settings, and the membership a member may show (§8.8)

Spec §8.8 and §8.1's Settings group. 🔴 **This is the switch the invitation card promises** — *"Your membership stays off your profile unless you turn it on."* Plan 2 deferred it on the argument that the promise is a floor and shipping the switch later does not break it. This is later.

**Files:**
- Create: `supabase/migrations/20261230000700_member_display_and_settings.sql`, `src/hooks/useCommunitySettings.ts`, `src/hooks/useProfileCommunities.ts`, `src/components/CommunitySettings.tsx`
- Modify: `src/components/CommunityManage.tsx`, `src/components/ProfileSlices.tsx`, `src/lib/devMockData.ts`, `scripts/check-write-access.mjs` (121, 111's list)

**Interfaces:**
- Produces:
  - table `civic_spaces.community_member_display (community_id uuid NOT NULL REFERENCES communities(id) ON DELETE CASCADE, user_id text NOT NULL, scope text NOT NULL CHECK (scope IN ('friends','public')), PRIMARY KEY (community_id, user_id))` — **the absence of the row is the default and the safe state**
  - `set_community_display(p_community_id uuid, p_scope text) RETURNS void` — `NULL` deletes the row
  - `profile_communities(p_user_id text) RETURNS TABLE (community_id uuid, name text, slug text)`
  - `set_community_settings(p_community_id uuid, p_roster_visibility text, p_allow_member_display boolean) RETURNS void`

- [ ] **Step 1: Write the failing assertion 121, and extend 111**

```js
check(
  121,
  'effective display is evaluated server-side, by all three terms',
  (() => {
    let sql = ''
    try {
      sql = readFileSync(
        new URL('../supabase/migrations/20261230000700_member_display_and_settings.sql', import.meta.url),
        'utf8',
      ).replace(/^\s*--.*$/gm, '')
    } catch {
      return false
    }
    const bodies = sql.split(/CREATE OR REPLACE FUNCTION/).slice(1)
    const fn = bodies.find((b) => /^\s*civic_spaces\.profile_communities\b/.test(b)) ?? ''
    // Absent reads as empty, which fails below rather than throwing and taking
    // the whole run with it — the shape assertion 105 already uses.
    let client = ''
    try {
      client = readFileSync(new URL('../src/hooks/useProfileCommunities.ts', import.meta.url), 'utf8')
    } catch { /* empty */ }
    return (
      /allow_member_display/.test(fn) &&
      /community_member_display/.test(fn) &&
      /friendships|'public'/.test(fn) &&
      /profile_communities/.test(client) &&
      !/\.from\(\s*['"]community_member_display/.test(client)
    )
  })(),
  'anti-goal 1: if several members of a private community display it publicly, the\n' +
    "          community's existence and a partial roster become readable by anyone — for the\n" +
    '          PTA case, a list of parents at a named school. A client filtering a list it was\n' +
    '          already handed has already been handed it.',
)
```

Add **both** `'set_community_settings'` and `'set_community_display'` to 111's `GATED` list, and this file to the migrations it reads.

🔑 `set_community_display` is a member changing their **own** setting, which looks like `leave_community` — the one function deliberately left ungated, because a suspended member who wants out of a room should not be held in it. It is not the same, and the difference is the direction: leaving withdraws something, and this **publishes** a private community's existence to the member's friends or to anyone. A suspended member turning their membership on is anti-goal 1 performed by the one account the platform has already judged. Gate it, and put that reasoning in the guard's comment beside `leave_community`'s, so the next person comparing the two finds the answer rather than the resemblance.

- [ ] **Step 2: Run it and watch 121 and 111 fail**

Run: `npm run check:write-access`
Expected: `FAIL 121`, `FAIL 111`.

- [ ] **Step 3: Write the migration**

The table first, RLS enabled with **one** policy (`user_id = civic_spaces.current_user_id()`, SELECT only), revoked from `PUBLIC, anon`, `GRANT SELECT TO authenticated`. Then:

**`set_community_display`** — `connect.caller_may_write()` (see Step 1 for why this one is gated and `leave_community` is not); the caller must be a member of that community; `p_scope NULL` deletes the row, otherwise upsert. A member's own setting, and nobody else's — there is no argument for whose it is.

**`profile_communities`** — the whole of §8.8 in one body. For `p_user_id`, return a community only where **all three** hold:
1. `communities.allow_member_display` is true;
2. a `community_member_display` row exists for `(community, p_user_id)`;
3. the viewer satisfies its scope — `'public'` always; `'friends'` only where a `FRIEND` row joins the viewer to `p_user_id` in `civic_spaces.friendships`.
Viewing your own profile returns your own rows regardless of 1 and 3, so the switch's state is visible to the person who set it.
⚠️ **Do not "fix" `useProfileSlices`.** It reads another member's `slice_members`, gets zero rows, and that is what keeps membership off profiles today. The display path is this DEFINER, not a relaxed policy.

**`set_community_settings`** — a community moderator of that community, a platform moderator, or a super-admin; `connect.caller_may_write()`; validates `p_roster_visibility IN ('anonymous','members')`; updates both columns. Writes an `action_log` row? **No** — a settings change is not a moderation action and `action_log`'s CHECK does not carry one. Say so in a comment, because it is the obvious next thing and the trail's vocabulary is deliberately small.

Revokes, grants, readbacks.

- [ ] **Step 4: Rehearse, rolled back**

| Arm | Expected |
|---|---|
| a member sets `public`, community `allow_member_display = false` | row written; `profile_communities` as a stranger returns **0** |
| the moderator flips `allow_member_display` to true | the same call now returns **1** |
| scope `friends`, viewer is not a friend | 0 rows |
| scope `friends`, viewer is a friend | 1 row |
| the member views their own profile, `allow_member_display = false` | 1 row — they can see their own switch |
| `set_community_display` by a non-member | `RAISED: forbidden` |
| `set_community_settings` by an ordinary member | `RAISED: forbidden` |
| `set_community_settings` with `p_roster_visibility = 'everyone'` | raises |
| `has_function_privilege('anon', …)` ×3 | **false** |

- [ ] **Step 5: The surfaces**

`CommunitySettings.tsx` — the Settings group in `CommunityManage`: `roster_visibility` (two options, each with the sentence that says what it does), `allow_member_display` (one switch, with the sentence that says it **overrides every member's own choice**), and nothing else. The per-moderator `can_invite` toggle stays in People, where plan 2 put it.
🔴 **No community-wide "any member may invite" switch.** §8.3 scopes it out of this increment: it is a column, a DEFINER branch and a guard for a case neither alpha community has asked for.

`ProfileSlices.tsx` renders the communities `profile_communities` returns, and on the viewer's own profile renders the scope control beside each community they are in.

- [ ] **Step 6: Fixtures, the four-way harness, the full sweep, commit**

Fixtures for all three display states plus both roster settings.

Extend `scripts/shoot-manage.mjs`: the three Manage groups each reachable by `document.elementFromPoint()` at the control's centre, not merely present; the tombstone rendering in the feed; a History page past its 50th entry; painted contrast ≥ 4.5:1 via `fillRect` + `getImageData` on the tombstone's text and the History's reason labels. 🔴 Use `:visible` in every count selector — a bare `h2` in plan 1's harness counted headings the page hides with `display:none`.

Run: `npm run build && npm run check:write-access && npm run check:composition && npm run guards:browser && npm run shoot:manage`
Expected: all green, 0 FAIL — `PASS 121`, `PASS 111`, and every assertion from 112 on still passing. ⚠️ `guards:browser` runs all five even after one goes red; read every line, not the exit code. Run it in **both** arms — `VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= npm run with-dev -- …` is the fresh-clone arm — because a guard whose colour depends on `.env.local` is this repo's most expensive recurring mistake.

`feat(20-02): community settings, and the membership switch the invitation card promised`

---

## After the plan

1. **Final whole-branch review** on the most capable model, with this plan's Review Focus passed verbatim.
2. **Then, and only with explicit authorisation: apply the eight migrations to production**, in file order, each with its counts read back. Then `NOTIFY pgrst, 'reload schema'`, wait, then:
   - `npm run check:anon-read -- --place federal:US` — must stay **0 FAIL** with the anon-executable DEFINER set still **exactly four** despite fourteen new DEFINERs, and with the new removed-post absence assertion passing. ⚠️ Pass `federal:US` explicitly; the default fixture is a place with no posts since the 2026-12-12 purge, and that failure reads exactly like a broken RPC.
   - `npm run check:grants` — `public` gained no view here, but the default privileges that made the last one anon-readable are still in place.
3. **Then merge.** The database leads the frontend, as it did for plans 1 and 2: merging first ships a console reading functions production does not have.
4. 🔴 **The three live assertions §10 owes, re-run against production after the apply**, not before and not from a type-check:
   - a non-member cannot read a community's posts;
   - a community moderator cannot act outside their own community;
   - the unnamed removal announcement really is unnamed in an `anonymous`-roster community — **the one new leak this design could introduce**.
5. `check:place-entry` **8** — confirm it still asserts the disappear-and-return pair rather than a frozen tab list (§10).
6. Still owed to ev-accounts and still unsent: the **A1 reversal** (C10) and the `public.admin_users` grant report (C2). A1 is now the gate on **six people's** moderators getting member removal at all — §8.3's disabled-and-explained state is not a parking space, it is a bill.

## What this plan deliberately does NOT build

- **The Community Council and its jury** (§2.1). Out of scope, and the reason reasons are required data rather than a notes field: the trail this plan writes is the substrate a Council would read.
- **Email invitations to people with no EV account** — 20-05, and ev-accounts' half.
- **Member-created communities.** An EV admin stands every community up.
- **Reply tombstones.** `community_remove_post` takes a post; `mod_action`'s reply branch sets `is_deleted` and nothing else, and a reply tombstone with a blank actor is Review Focus 1 one table over.
- **A community-wide "any member may invite" switch** (§8.3).
- **Restricting the flag queue.** Chris's tier split put flags with platform moderators on purpose; this plan labels and logs it instead (§8.5).
