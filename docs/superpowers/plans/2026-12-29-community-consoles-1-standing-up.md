# Community Consoles, Plan 1 — Standing Up: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make standing up a community a form rather than a migration, and give the
platform its first moderators — without creating any way to remove anything.

**Architecture:** Three migrations and one new route. The moderation vocabulary moves out of a
CHECK constraint into `civic_spaces.moderation_reasons`; `civic_spaces.moderators` gains a
super-admin flag and its first two rows; `create_community` becomes a `SECURITY DEFINER` function
that writes the `slices` row, the `communities` row and the first moderator row in one
transaction. The super-admin console is a new wouter route at `/admin`, beside the existing
`/accounts`, carrying a paginated searchable community list and the create form.

**Tech Stack:** Postgres (Supabase, schema `civic_spaces`) · React 19 · TypeScript · Vite 6 ·
Tailwind v4 · wouter · TanStack Query · `@supabase/supabase-js` · `@empoweredvote/ev-ui`

**Spec:** `docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md`
(approved 2026-12-29). This plan implements **§9 step 1 only** — §8.2, §8.7, the §8.1 role
ladder and the super-admin console's create-and-list half. Plans 2 and 3 follow.

---

## Global Constraints

Every task's requirements implicitly include all of these.

- 🔴 **`mcp__supabase-local` IS PRODUCTION.** Read-only work goes behind
  `set local default_transaction_read_only = on`. **No migration in this plan is applied to
  production without Chris authorising that specific apply.** Rehearse inside
  `BEGIN; … ROLLBACK;` and report the readback numbers; then stop and ask.
- 🔴 **No production user id in any committed file.** This repo is public. Seeds select on
  `display_name`, the way `20261227000000_communities.sql` sections 4–5 already do.
- 🔴 **Every new `SECURITY DEFINER` in `civic_spaces` is anon-callable the moment it is
  created.** `REVOKE EXECUTE ON FUNCTION … FROM PUBLIC, anon;` beside its own `CREATE FUNCTION`,
  then `GRANT EXECUTE … TO authenticated`. `check:anon-read` 3a asserts the anon-executable
  DEFINER set is **exactly** the four public RPCs — it must stay exactly four.
- 🔴 **A `REVOKE` that cannot revoke does not error.** Read the privilege back with
  `has_function_privilege` / `has_table_privilege` in the same transaction.
- 🔴 **Verify on ROW COUNTS**, never on a tool's success message. Every migration ends with a
  `DO $verify$` block that RAISEs, following `20261227000000_communities.sql` section 6.
- **A community's name, tagline and mark are ROW VALUES.** `check:write-access` 92 goes red on a
  community display name as a literal in `src/`. The same rule governs a person's name.
- **Display `display_name` unconditionally; never read or display `legal_name`** (ADR 0007).
  `civic_spaces.connected_profiles` has no such column — C11 of the spec.
- **A signed-in member reads only five columns of `connected_profiles`**: `user_id`,
  `display_name`, `avatar_url`, `tier`, `created_at`. Selecting *or filtering on* any other is a
  `42501` for the whole request. `select('*')` fails.
- **Every Supabase call is `.schema('civic_spaces')`.**
- **Tailwind: write the light value and the `dark:` counterpart together, every time.** Dark is
  the default. Light text runs `gray-900`/`gray-600`/`gray-500`; `gray-400` is decoration only.
- **`npm run build` is `tsc -b && vite build`** and is the frontend's only real check. The root
  `tsconfig.json` is a solution file; a new `tsconfig.*.json` must be added to `references`.
- **Branch from `origin/main` after a `git fetch`.** Never push, PR or merge unasked.
- **Stop any dev server you start** (`npm run dev:stop`); never step around one already running.
- **Guard scripts are the test framework.** This repo has none other. A new behaviour is proven
  by an assertion in `scripts/check-*.mjs` that you watched FAIL first.

## Review Focus

Five failure modes the spec implies that no task's happy path exercises. Each has its test
assigned to the task that owns the code.

1. **A non-super-admin calls `create_community` directly through PostgREST.** The console hides
   the button; the function is the gate. Expected: refused, no rows written. → Task 3.
2. **`anon` calls any function this plan creates.** Postgres grants EXECUTE to PUBLIC by default
   and `anon` resolves this schema. Expected: refused, and the anon-executable DEFINER set is
   still exactly four. → Task 3.
3. **`create_community` is called with a slug or a geoid that already exists.** Expected: the
   whole call fails and leaves no orphan `slices` row — the failure mode that would otherwise
   seed a second EV-Volunteers-shaped mess. → Task 3.
4. **A `moderation_reasons` row is retired (`is_active = false`) while old rows point at it.**
   Expected: the old `flags` row still resolves its label; only the picker stops offering it. →
   Task 1.
5. **The admin community list pages past a filtered page, and renders at zero communities.**
   The `check:write-access` 85 trap: page on what the query READ, never on what survived a
   filter. → Task 4.

---

## File Structure

| File | Responsibility |
|---|---|
| `supabase/migrations/20261229000000_moderation_reasons.sql` | the vocabulary table, its seed, and `flags.category` becoming an FK |
| `supabase/migrations/20261229000100_moderator_tiers.sql` | `moderators.is_super_admin`, and the two seed rows |
| `supabase/migrations/20261229000200_create_community.sql` | the `create_community` DEFINER |
| `supabase/migrations/20261229000300_admin_list_communities.sql` | the cross-community list DEFINER, super-admin only |
| `src/hooks/useModerationReasons.ts` | reads the vocabulary; one hook, two consumers later |
| `src/hooks/useAdminCommunities.ts` | the paginated, searchable community list, super-admin only |
| `src/hooks/useCreateCommunity.ts` | the create mutation |
| `src/components/AdminConsole.tsx` | the `/admin` route's shell: list + create |
| `src/components/AdminCreateCommunity.tsx` | the create form |
| `src/hooks/useModQueue.ts` (modify) | `useIsModerator` gains `useIsSuperAdmin` beside it |
| `src/components/ModeratorQueue.tsx` (modify) | `CATEGORY_OPTIONS` literal → the hook |
| `src/App.tsx` (modify) | the `/admin` route |
| `src/lib/devMockData.ts` (modify) | fixtures so the console renders on a fresh clone |
| `scripts/check-write-access.mjs` (modify) | assertions 94–98 |

---

### Task 1: The moderation vocabulary becomes a table

Spec §8.7, constraint C14.

**Files:**
- Create: `supabase/migrations/20261229000000_moderation_reasons.sql`
- Create: `src/hooks/useModerationReasons.ts`
- Modify: `src/components/ModeratorQueue.tsx:9-15`
- Modify: `scripts/check-write-access.mjs` (assertions 94, 95)

**Interfaces:**
- Produces: table `civic_spaces.moderation_reasons (key text PRIMARY KEY, label text NOT NULL,
  applies_to text[] NOT NULL, sort_order integer NOT NULL, is_active boolean NOT NULL DEFAULT
  true)`; hook `useModerationReasons(appliesTo: 'flag' | 'removal' | 'appeal'): { reasons:
  ModerationReason[], isLoading: boolean }` where
  `ModerationReason = { key: string; label: string }`.

- [ ] **Step 1: Write the failing guard assertions**

In `scripts/check-write-access.mjs`, after assertion 93, add 94 and 95 in the file's existing
`check(n, label, ok, detail)` style:

```js
// 94 — C14. The category vocabulary is data, not two hand-mirrored copies.
check(94, 'ModeratorQueue reads categories from the hook, not a literal array',
  controlOk && !/const CATEGORY_OPTIONS\s*:/.test(stripComments(modQueueSrc)) &&
    /useModerationReasons/.test(modQueueSrc),
  controlOk ? 'CATEGORY_OPTIONS is still a literal in ModeratorQueue.tsx (C14).'
            : 'CONTROL FAILED: the scanner no longer catches a planted literal array.')

// 95 — retiring a reason must not rewrite history.
check(95, 'a retired reason still resolves for rows that already point at it',
  resolveReasonLabel(RETIRED_FIXTURE, 'misinformation') === 'Misinformation' &&
    pickerOptions(RETIRED_FIXTURE, 'flag').every((o) => o.key !== 'misinformation'),
  'An is_active=false reason either vanished from an existing row (history rewritten) or is\n' +
    '          still being offered in the picker.')
```

The control for 94 mirrors 92's: the regex must match a planted literal and must **not** match
the same text inside a comment.

- [ ] **Step 2: Run the guard and watch 94 and 95 fail**

Run: `npm run check:write-access`
Expected: `FAIL 94`, `FAIL 95`, and the previously passing count unchanged.

- [ ] **Step 3: Write the migration**

`20261229000000_moderation_reasons.sql`, following `20261227000000_communities.sql`'s shape —
header comment stating what it is and what must not be done to it, then:

- `CREATE TABLE civic_spaces.moderation_reasons` with the columns in the Interfaces block.
  `applies_to` is **`text[]`, not a single value** (spec §8.7): one reason serves more than one
  surface, and two rows retired in lockstep will not be.
- Seed exactly four rows, matching today's live CHECK constraint so nothing in the queue
  changes meaning: `spam`/Spam, `harassment`/Harassment, `misinformation`/Misinformation,
  `other`/Other — each `applies_to = ARRAY['flag','removal']`, `sort_order` 10/20/30/40,
  `is_active = true`.
- Replace `flags_category_check` with a foreign key to `moderation_reasons(key)`.
  🔴 **An FK, not a second CHECK** — the point of C14 is one copy.
- RLS enabled; `SELECT` to `authenticated`; `REVOKE ALL … FROM PUBLIC, anon` **before** the
  grant. The vocabulary is not secret, but `anon` holds schema USAGE and the repo's precedent is
  two mechanisms, not one.
- A `DO $verify$` block asserting: 4 rows, 4 active, the FK exists, and that no grantee other
  than `postgres`/`authenticated SELECT` holds anything (copy section 6's `role_table_grants`
  query, grantee included — the earlier form of that check could not see an `anon` SELECT).

- [ ] **Step 4: Rehearse the migration against production, inside a transaction**

Run it through `mcp__supabase-local` wrapped in `BEGIN; … ROLLBACK;`. Read back and report: row
count, active count, `has_table_privilege('anon', 'civic_spaces.moderation_reasons', 'SELECT')`
(expected `false`), and that `civic_spaces.flags` still holds its existing rows.
Expected: 4 / 4 / false, flags unchanged. **Then STOP and ask Chris to authorise the apply.**

- [ ] **Step 5: Write `useModerationReasons`**

`src/hooks/useModerationReasons.ts` — TanStack Query, `queryKey: ['moderation-reasons',
appliesTo]`, `.schema('civic_spaces').from('moderation_reasons')`, filtering
`.contains('applies_to', [appliesTo])` and `.eq('is_active', true)`, ordered by `sort_order`.
`staleTime` 5 minutes: the vocabulary changes about never.
🔴 **Active-only is the PICKER's filter, not the resolver's.** A second export,
`useReasonLabels()`, returns every row including retired ones, keyed by `key`, for rendering an
existing row's label. Review Focus 4 is the reason these are two reads and not one.

- [ ] **Step 6: Swap `CATEGORY_OPTIONS` for the hook**

In `ModeratorQueue.tsx`, delete the literal array (lines 9–15) and build the options from
`useModerationReasons('flag')`, keeping `{ value: '', label: 'All' }` as the first entry — it is
a filter affordance, not a category, and has no row.

- [ ] **Step 7: Run the guard and the build**

Run: `npm run check:write-access && npm run build`
Expected: `PASS 94`, `PASS 95`, 0 FAIL; build green.

- [ ] **Step 8: Commit**

```bash
git add supabase/migrations/20261229000000_moderation_reasons.sql src/hooks/useModerationReasons.ts src/components/ModeratorQueue.tsx scripts/check-write-access.mjs
git commit -m "feat(moderation): the reason vocabulary is a table, not a CHECK constraint

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 2: Two platform moderators, one super-admin

Spec §8.1, §8.5, §12.1. 🔴 This is the task that grants `mod_action`, which runs with every
policy in this schema skipped and carries platform-wide suspend. Read §12.1 before writing it.

✅ **Seed now, not when the first flag arrives.** Chris, 2026-12-29, asked directly and answering
with the suspend reach stated: *"seed the moderators now."* So this task applies its seed in
sequence with the rest of the plan; do not defer it or raise the question again.

**Files:**
- Create: `supabase/migrations/20261229000100_moderator_tiers.sql`
- Modify: `src/hooks/useModQueue.ts` (add `useIsSuperAdmin`)
- Modify: `scripts/check-write-access.mjs` (assertion 96)

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces: column `civic_spaces.moderators.is_super_admin boolean NOT NULL DEFAULT false`;
  hook `useIsSuperAdmin(userId: string | null): UseQueryResult<boolean>`, beside the existing
  `useIsModerator`.

- [ ] **Step 1: Write the failing guard assertion**

```js
// 96 — §12.1. public.admin_users means "an admin of something at EV", not "a Civic Spaces
// moderator". EmpoweredDeb was added 2026-11-30 for CTC and must not arrive here.
check(96, 'the moderator seed names accounts and never derives them from public.admin_users',
  controlOk && !/FROM\s+public\.admin_users/i.test(seedSrc) &&
    /display_name/.test(seedSrc),
  controlOk ? 'The seed selects from public.admin_users. An admin added upstream for an\n' +
              '          unrelated product would become a Civic Spaces moderator by arriving (§12.1).'
            : 'CONTROL FAILED: the scanner no longer catches a planted admin_users select.')
```

`seedSrc` is the text of `20261229000100_moderator_tiers.sql`. The control plants
`INSERT INTO x SELECT user_id FROM public.admin_users` and requires a match.

- [ ] **Step 2: Run the guard and watch 96 fail**

Run: `npm run check:write-access`
Expected: `FAIL 96` — the migration does not exist yet, so `seedSrc` is empty and the
`display_name` clause is false.

- [ ] **Step 3: Write the migration**

`20261229000100_moderator_tiers.sql`:

- `ALTER TABLE civic_spaces.moderators ADD COLUMN is_super_admin boolean NOT NULL DEFAULT false;`
  with a `COMMENT ON COLUMN` saying what the flag buys (create a community, read inside any
  community, appoint platform moderators) and that it is seeded once, never read from
  `public.admin_users` live.
- Seed **exactly two rows**, each an `INSERT … SELECT` keyed on
  `civic_spaces.connected_profiles.display_name`: `'Kades'` with `is_super_admin = true`, and
  `'chrisandrewsedu'` with `is_super_admin = false`. `granted_by = 'system'`.
  ⛔ **Not `EmpoweredDeb`.** Chris, 2026-12-29: *"No on Deb, she's not intended as a Super
  Admin, just an admin for CTC, for now."*
  ⛔ **Never `INSERT … SELECT FROM public.admin_users`** — §12.1, and assertion 96.
- A `DO $verify$` block asserting **exactly 2** rows in `civic_spaces.moderators` and **exactly
  1** with `is_super_admin`, raising with the counts it found. A sub-select that matches nothing
  inserts nothing and does not error; this block is the only thing that catches a renamed
  account.

- [ ] **Step 4: Rehearse against production inside a transaction**

`BEGIN; … ROLLBACK;`. Report: moderator row count, super-admin count, and — before the insert —
`SELECT count(*) FROM civic_spaces.connected_profiles WHERE display_name IN ('Kades',
'chrisandrewsedu')`.
Expected: 2 matched, then 2 rows / 1 super-admin. A pre-count of anything but 2 means a display
name changed: **stop, do not guess a name.**
**Then STOP and ask Chris to authorise the apply.**

- [ ] **Step 5: Add `useIsSuperAdmin`**

In `src/hooks/useModQueue.ts`, beside `useIsModerator`: same shape, selecting
`user_id, is_super_admin` and returning `data?.is_super_admin === true`.
🔑 **Two hooks, not one with a parameter** — the call sites ask different questions and one of
them gates community creation.

- [ ] **Step 6: Run the guard and the build**

Run: `npm run check:write-access && npm run build`
Expected: `PASS 96`, 0 FAIL; build green.

- [ ] **Step 7: Commit**

```bash
git add supabase/migrations/20261229000100_moderator_tiers.sql src/hooks/useModQueue.ts scripts/check-write-access.mjs
git commit -m "feat(moderation): platform moderator and super-admin tiers, seeded by name

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 3: `create_community`

Spec §8.2. Owns Review Focus 1, 2 and 3.

**Files:**
- Create: `supabase/migrations/20261229000200_create_community.sql`
- Modify: `scripts/check-write-access.mjs` (assertion 97)

**Interfaces:**
- Consumes: `civic_spaces.moderators.is_super_admin` (Task 2).
- Produces: `civic_spaces.create_community(p_name text, p_slug text, p_tagline text,
  p_first_moderator text) RETURNS uuid` — the new `communities.id`.

- [ ] **Step 1: Write the failing guard assertion**

```js
// 97 — C5. Every DEFINER added to this schema is anon-callable the moment it exists.
check(97, 'create_community revokes from PUBLIC and anon beside its own CREATE FUNCTION',
  /REVOKE\s+EXECUTE[\s\S]{0,200}FROM\s+PUBLIC\s*,\s*anon/i.test(createSrc) &&
    /GRANT\s+EXECUTE[\s\S]{0,200}TO\s+authenticated/i.test(createSrc),
  'A SECURITY DEFINER was added without the revoke beside it. check:anon-read 3a will go red,\n' +
    '          correctly — the anon-executable DEFINER set must stay exactly the four public RPCs.')
```

- [ ] **Step 2: Run the guard and watch 97 fail**

Run: `npm run check:write-access`
Expected: `FAIL 97`.

- [ ] **Step 3: Write the migration**

`20261229000200_create_community.sql`. The function is `SECURITY DEFINER`, `SET search_path = ''`
(every object fully qualified), and does, in order:

1. Raise `'forbidden'` unless the caller holds `is_super_admin` — resolved through
   `civic_spaces.current_user_id()`, never a passed-in id.
   🔑 **One generic `'forbidden'`**, matching `mod_action`'s precedent: a caller must not learn
   from the error whether they are a moderator, a super-admin, or unknown.
2. `INSERT INTO civic_spaces.slices (slice_type, geoid) VALUES ('community', <geoid>)` where
   `<geoid>` is the slug upper-cased with non-alphanumerics replaced by `_`.
   🔴 **The new slice is NOT added to `PUBLIC_SLICE_TYPES` or `SPLITTABLE_SLICE_TYPES`** — a new
   type is private and unsplittable by default (spec §8.2; `check:write-access` 63 pins it).
3. `INSERT INTO civic_spaces.communities (...)` with `icon_url` left NULL and
   `created_by = civic_spaces.current_user_id()`.
   🔴 **`icon_url` stays NULL.** A community with no licensed mark renders name-only. No Braver
   Angels image is committed to this repo until Chris says written permission exists.
4. `INSERT INTO civic_spaces.community_moderators` for `p_first_moderator`, `can_invite = true`.
5. `RETURN` the new community id.

The whole body is one transaction by construction, so a duplicate slug or geoid raises and
**leaves no orphan `slices` row** — Review Focus 3. Do not add exception handling that would
swallow it.

Then: `REVOKE EXECUTE ON FUNCTION civic_spaces.create_community(text, text, text, text) FROM
PUBLIC, anon;` and `GRANT EXECUTE … TO authenticated;` — and a `DO $verify$` block reading
`has_function_privilege('anon', …, 'EXECUTE')` back as `false`, because a REVOKE that cannot
revoke does not error.

- [ ] **Step 4: Rehearse the three refusals and the happy path, in one transaction**

`BEGIN; … ROLLBACK;` against production, as four calls:

| Call | Expected |
|---|---|
| as the super-admin, a fresh slug | returns a uuid; `slices` +1, `communities` +1, `community_moderators` +1 |
| as a platform moderator who is not super-admin | `forbidden`; counts unchanged |
| as a signed-in member with no moderator row | `forbidden`; counts unchanged |
| as the super-admin, with slug `'braver-angels'` | raises; **`slices` count unchanged** — the orphan check |

Mint the non-super-admin viewers from `SUPABASE_JWT_SECRET` the way `check:anon-read` does, or
run the body's authorisation branch directly with `SET LOCAL role`. Report the four outcomes and
the row counts either side. **Then STOP and ask Chris to authorise the apply.**

- [ ] **Step 5: Run `check:anon-read` against production**

Run: `npm run check:anon-read -- --place federal:US`
Expected: the anon-executable DEFINER set is still **exactly four**, 0 FAIL.
⚠️ Pass `federal:US` explicitly — the script's default fixture is a place with no posts since
the 2026-12-12 purge, and that failure reads exactly like a broken RPC.

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/20261229000200_create_community.sql scripts/check-write-access.mjs
git commit -m "feat(communities): create_community, super-admin only

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 4: The `/admin` route and the community list

Spec §8.1 (the super-admin console is its own route), §8.6. Owns Review Focus 5.

**Files:**
- Create: `supabase/migrations/20261229000300_admin_list_communities.sql`
- Create: `src/hooks/useAdminCommunities.ts`
- Create: `src/components/AdminConsole.tsx`
- Modify: `src/App.tsx:1-25`
- Modify: `src/lib/devMockData.ts`
- Modify: `scripts/check-write-access.mjs` (assertion 98)

**Interfaces:**
- Consumes: `useIsSuperAdmin(userId)` (Task 2).
- Produces: `useAdminCommunities({ search }: { search: string }): UseInfiniteQueryResult<{ rows:
  AdminCommunityRow[]; fetched: number }>` where `AdminCommunityRow = { id, slug, name, tagline,
  memberCount, moderatorCount, createdAt }`.

- [ ] **Step 1: Write the failing guard assertion**

```js
// 98 — the 85 trap, one table over. A paged query whose rows are filtered afterwards must
// page on what it READ, or the list stops at the first filtered row and hides the rest.
check(98, 'useAdminCommunities pages on fetched, not on the surviving row count',
  /fetched/.test(adminSrc) && !/getNextPageParam[\s\S]{0,160}rows\.length/.test(adminSrc),
  'getNextPageParam reads the filtered length. A short page would read as the last page\n' +
    '          (check:write-access 85, same shape).')
```

- [ ] **Step 2: Run the guard and watch 98 fail**

Run: `npm run check:write-access`
Expected: `FAIL 98`.

- [ ] **Step 3: Write `useAdminCommunities`**

`useInfiniteQuery`, page size 50, ordered by `name`. Returns **both** the mapped rows and
`fetched` — the count the paged query read, before any client-side work — and
`getNextPageParam` reads `fetched`, never `rows.length`.
Search filters server-side on `name` and `slug` with `ilike`.
🔑 A super-admin is not a member of most of these communities, so `communities_select_member`
refuses them — the list cannot be a table read. It goes through
`civic_spaces.admin_list_communities(p_search text, p_limit int, p_offset int)`, created in
`supabase/migrations/20261229000300_admin_list_communities.sql`: `SECURITY DEFINER`,
`SET search_path = ''`, the same super-admin check and the same generic `'forbidden'` as
`create_community`, the same `REVOKE … FROM PUBLIC, anon` and `has_function_privilege` readback,
returning `id, slug, name, tagline, member_count, moderator_count, created_at`.
🔴 **It returns the row count it READ**, so the hook's `fetched` is the server's answer and not a
client-side `length` — which is the whole of assertion 98.
Rehearse it in the same `BEGIN; … ROLLBACK;` shape as Task 3 Step 4, with a non-super-admin
refusal arm, and **stop for Chris's authorisation before applying.**

- [ ] **Step 4: Write `AdminConsole.tsx` and mount it**

A `/admin` route in `App.tsx`, beside `/accounts`, following that route's pattern for hiding the
shell. The console renders the searchable list; every row shows name, slug, member count and
moderator count.
🔴 **A viewer without `is_super_admin` gets the same "not found" the route would give anyone
else** — never a "you are not an admin" message, which confirms the route exists.
Both colour schemes, both breakpoints; reuse `WidgetCard` and `react-loading-skeleton` matching
`FeedSkeleton`.

- [ ] **Step 5: Add dev fixtures**

Extend `devMockData.ts` so the console renders on a fresh clone with no `.env.local` — the
pattern `MOCK_COMMUNITIES` already follows, and the reason `devMockData.ts` is exempt from
assertion 92. Include **zero-community** and **one-page-plus-one** fixtures: Review Focus 5's
empty state and its pagination boundary.

- [ ] **Step 6: Run the guards and the build**

Run: `npm run check:write-access && npm run build && npm run guards:browser`
Expected: `PASS 98`, 0 FAIL on each; build green.
⚠️ `guards:browser` runs all four even after one goes red and exits non-zero if any did. Budget
several minutes. Run it in **both** arms — `VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= npm run
with-dev -- …` is the fresh-clone arm — because a guard whose colour depends on `.env.local` is
this repo's most expensive recurring mistake.

- [ ] **Step 7: Commit**

```bash
git add src/hooks/useAdminCommunities.ts src/components/AdminConsole.tsx src/App.tsx src/lib/devMockData.ts scripts/check-write-access.mjs
git commit -m "feat(admin): the super-admin console route and community list

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 5: The create-community form

Spec §8.2 — the deliverable that makes community #3 a form rather than a migration.

**Files:**
- Create: `src/hooks/useCreateCommunity.ts`
- Create: `src/components/AdminCreateCommunity.tsx`
- Modify: `src/components/AdminConsole.tsx`

**Interfaces:**
- Consumes: `create_community(p_name, p_slug, p_tagline, p_first_moderator)` (Task 3);
  `useAdminCommunities` (Task 4) for the invalidation key.
- Produces: `useCreateCommunity(): UseMutationResult<string, Error, { name: string; slug: string;
  tagline: string; firstModerator: string }>`.

- [ ] **Step 1: Write the mutation**

`useCreateCommunity` calls the RPC, invalidates `['admin-communities']` on success, and calls
`noteWriteError(error)` beside its `throw` — the rule every write path in this repo follows, and
a fifth that does not is a surface still offering a control the database will only refuse.

- [ ] **Step 2: Write the form**

Name, slug, tagline, first moderator. The moderator field searches through
`discoverable_members` (the existing `useMemberSearch` arm) — **do not add a second member
search**. The slug is derived from the name and editable, and the form states, beside it, that
the slug is permanent and becomes the community's geoid.

- [ ] **Step 3: Drive it, in both schemes and both breakpoints**

Run: `npm run dev`, create a community against **local fixtures** (no `.env.local`), then
`npm run dev:stop`.
Expected: the new row appears in the list; an empty name or slug is refused before the call; a
duplicate slug surfaces the server's refusal as a toast rather than a blank screen.
🔴 **Look at the screenshots** — a clean run only proves the page did not throw. Judge light and
dark, desktop and mobile; a change that looks right in only one of the four is not done.

- [ ] **Step 4: Run the build and the full guard set**

Run: `npm run build && npm run check:write-access && npm run guards:browser`
Expected: green, 0 FAIL.

- [ ] **Step 5: Commit**

```bash
git add src/hooks/useCreateCommunity.ts src/components/AdminCreateCommunity.tsx src/components/AdminConsole.tsx
git commit -m "feat(admin): create a community from a form

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

## What this plan deliberately does NOT build

Named here because each is the obvious next thing and belongs to a later plan:

- **Invites, accept/decline, leave, appointment** — Plan 2.
- **Removal, reasons on an action, tombstones, the trail, appeals, admin reach, the governance
  page** — Plan 3. 🔴 Nothing in this plan may remove anything. The build order exists so that
  a community cannot have a removal before it has a reason attached to one.
- **The Manage tab inside a community.** Plan 2 opens it; this plan's console is the
  cross-community route only.
- **A1.** EV Volunteer Team keeps `slice_type = 'volunteer'` until ev-accounts stops calling
  `assignVolunteerIfEligible`. Nothing here touches it.

## Hand-off state this plan leaves

- `civic_spaces.moderators`: 2 rows, 1 super-admin. The platform Moderation Queue reaches
  someone for the first time.
- `civic_spaces.moderation_reasons`: 4 rows, and `flags.category` pointing at them.
- `create_community` live and super-admin-only; community #3 costs a form.
- Nothing destructive exists. No member can be removed, because removal is not built.
