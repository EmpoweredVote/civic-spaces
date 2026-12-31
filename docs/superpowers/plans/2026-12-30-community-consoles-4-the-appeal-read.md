# The appeal read: a decider stops ruling blind — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A platform moderator deciding an appeal against a post removal can read
that one post, by pressing a control that says the read is recorded, and the
community's History says it happened.

**Architecture:** One `SECURITY DEFINER` function, `appeal_read_post(p_appeal_id)`,
authorised on three conditions and writing its `action_log` row **before** it
returns anything. One mutation hook, so a read is a press and never a render. One
control on the appeal card in the existing moderator queue. One new sentence in
`historyLine`, and a new guard that would have caught its absence.

**Tech Stack:** Postgres / Supabase (`civic_spaces` schema), React 19 +
TypeScript, TanStack Query, Tailwind v4. No test framework — the `check:*` guard
scripts and the `shoot:*` harnesses are the tests.

**Spec:** `docs/superpowers/specs/2026-12-30-reading-removed-content-design.md`
(§5 is this increment; §7 is C, which is **not** in this plan). Its parent is
`docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md`
§8.4 and §8.5.

**Base:** `feat/20-02-the-way-out`. This plan depends on that branch's
`appeals` table, `get_mod_queue` v3, `action_log.community_id` and
`moderation_reasons`, **none of which is applied to production yet**. Build on
the branch; apply in file order after 20-02's eight migrations, and only with
Chris's explicit authorisation.

## Global Constraints

Copied from the specs and from `CLAUDE.md`. Every task's requirements include
these.

- 🔴 **`mcp__supabase-local` and `~/.cs-db-url` are PRODUCTION.** Every rehearsal
  runs inside `BEGIN … ROLLBACK`. Never echo the connection string.
- 🔴 **No production user id in any committed file.** This repo is public.
  Rehearsals resolve actors by `display_name` sub-select.
- 🔴 **A new `SECURITY DEFINER` function is anon-callable the moment it is
  created.** `REVOKE EXECUTE … FROM PUBLIC, anon` sits beside its own
  `CREATE FUNCTION`, and `GRANT … TO authenticated` beside that.
- 🔴 **`SET search_path = ''`** on every function, with every object
  schema-qualified.
- 🔴 **Every Supabase call from `src/` is `.schema('civic_spaces')`.**
- 🔴 **No community display name as a literal in `src/`** (`check:write-access`
  92). `devMockData.ts` is the one exemption; `src/mocks/` is not.
- 🔴 **Light and dark, desktop and mobile.** A change that looks right in one of
  the four is not done. Reuse the existing card vocabulary; introduce no new
  colour.
- 🔴 **Stop any dev server you start**; reuse one that is already running.
- The read is **not** gated on `connect.caller_may_write()`. Reading is not a
  power over anyone — the judgement already made for `get_mod_queue` and the four
  admin mirrors.

## Review Focus

The input classes the tasks' own tests do not exercise, most likely to bite
first:

1. **A read that happens by arriving.** A query, a refetch on window focus, a
   remount or a `useEffect` turns "a moderator chose to read the evidence" into
   "a moderator opened the queue" — and writes a row saying the first. Task 3
   pins the hook as a mutation; task 4 pins that no effect calls it.
2. **The same post read twice.** Two platform moderators reading the same
   evidence must leave two rows and two History entries. `admin_read` and
   `queue_read` are collapsed per day; this must not inherit that, or the second
   reader is invisible. Task 2's arm A6.
3. **An appeal against a member removal.** There is no post. The function must
   refuse rather than return an empty row, and the control must not render.
   The existing fixture appeal is exactly this case (task 4).
4. **A decided appeal.** The window is the decision. Once upheld or rejected the
   function refuses — otherwise `appeal_read_post` is a permanent reader of every
   post ever removed, which is admin reach wearing an appeal's name.
5. **A community moderator calling it.** They are not a platform moderator, they
   are often the person being appealed against, and `is_moderator()` is the only
   thing standing between them and the words they removed. Arm A3.

## File Structure

| File | Responsibility |
|---|---|
| `supabase/migrations/20261230000800_appeal_read.sql` | **Create.** Widens the `action_log` action CHECK to 11 values; creates `appeal_read_post`; revokes and grants it. |
| `src/lib/communityHistory.ts` | **Modify.** One `case 'appeal_read'` returning the member-facing sentence. |
| `src/types/database.ts` | **Modify.** `AppealEvidence`. |
| `src/hooks/useAppealEvidence.ts` | **Create.** The mutation, and its fixture branch. |
| `src/mocks/modQueue.ts` | **Modify.** A second appeal item, against a **post**, and the evidence fixture. |
| `src/components/ModeratorQueue.tsx` | **Modify.** The control, its sentence, and the block the words land in. |
| `scripts/check-write-access.mjs` | **Modify.** 123 (+ its control), 124, 125. |
| `scripts/shoot-mod.mjs` | **Modify.** Both halves: present on a post appeal, absent on a member appeal. |

---

### Task 1: The record admits the read, and a member can read the sentence

**Files:**
- Create: `supabase/migrations/20261230000800_appeal_read.sql` (section 1 only)
- Modify: `src/lib/communityHistory.ts`
- Modify: `scripts/check-write-access.mjs`

**Interfaces:**
- Consumes: 20-02's `action_log_action_check` (10 values) and `historyLine`.
- Produces: the action value `'appeal_read'`, and assertion 123, which every
  later action value must satisfy.

- [ ] **Step 1: Write assertion 123 and its control**

In `scripts/check-write-access.mjs`, after 122. It reads the **last**
`action_log_action_check` definition across
`supabase/migrations/20261230000000_the_record.sql` and
`supabase/migrations/20261230000800_appeal_read.sql` (comments stripped first,
the later file winning), collects the quoted values, and asserts each one appears
as `case '<value>':` in `src/lib/communityHistory.ts`.

```js
check(123, `every action_log action has a History sentence (${actions.length} checked)`,
  actions.length >= 10 && unrendered.length === 0, …)
```

The `>= 10` term is the control: an empty or failed parse would otherwise pass
forever, which is guard 92's two-spelling failure and guard 99's two-filename
allowlist. State in the failure text that the default branch renders
*"A moderation action was recorded"*, so a missing case is silent at a member.

- [ ] **Step 2: Run it against today's set**

Run: `npm run check:write-access`
Expected: PASS, `10 checked`. This is the control arm — the guard is right about
the set that exists.

- [ ] **Step 3: Add the action value**

Create `supabase/migrations/20261230000800_appeal_read.sql` with section 1 only:
`DROP CONSTRAINT action_log_action_check` and re-add it with the ten existing
values plus `'appeal_read'`, carrying the existing comment block forward and
adding one line for the new value. Write the constraint so **every row already in
the table satisfies it**.

- [ ] **Step 4: Run it again — watch it go red**

Run: `npm run check:write-access`
Expected: FAIL 123, naming `appeal_read` as unrendered, `11 checked`.

- [ ] **Step 5: Write the sentence**

In `src/lib/communityHistory.ts`, a `case 'appeal_read':` returning exactly:

```
Empowered.vote read a removed post while deciding an appeal
```

It names no EV individual (matching `appeal_upheld` / `appeal_rejected`), no
post, no author and no reason. It is **not** grouped with `admin_read` /
`queue_read`: those say *"read this community"*, which is a different and
misleading claim, and they are collapsed per day where this is not.

- [ ] **Step 6: Run it again — watch it pass**

Run: `npm run check:write-access`
Expected: PASS 123, `11 checked`, and no other assertion changed.

- [ ] **Step 7: Commit**

```bash
git add supabase/migrations/20261230000800_appeal_read.sql src/lib/communityHistory.ts scripts/check-write-access.mjs
git commit -m "feat(20-03): the record admits an appeal read, and says so in a sentence"
```

---

### Task 2: `appeal_read_post` — narrow, and on the record before it answers

**Files:**
- Modify: `supabase/migrations/20261230000800_appeal_read.sql` (section 2)
- Modify: `scripts/check-write-access.mjs` (assertion 124)
- Workspace: `<workspace>/t1-arms.sql` (rehearsal, not committed)

**Interfaces:**
- Consumes: `civic_spaces.is_moderator()`, `civic_spaces.appeals`,
  `civic_spaces.action_log` (with `community_id`), `civic_spaces.posts`,
  `civic_spaces.current_user_id()`.
- Produces: `civic_spaces.appeal_read_post(p_appeal_id uuid)` returning
  `(post_id uuid, title text, body text, created_at timestamptz)`.

- [ ] **Step 1: Write the rehearsal arms**

One file, run with `psql` against production inside `BEGIN … ROLLBACK`,
`ON_ERROR_STOP=1`, impersonating with
`PERFORM set_config('request.jwt.claims', json_build_object('sub', v_id)::text, true)`
and resolving every actor by `display_name` sub-select. Six arms, each printing
`OK` or `OK - WRONG`:

| Arm | Caller / state | Expected |
|---|---|---|
| A1 | platform moderator, pending post-removal appeal | 1 row, `body` is the removed post's body |
| A2 | an ordinary member of that community | `forbidden` |
| A3 | the community's **own** moderator, not a platform moderator | `forbidden` |
| A4 | platform moderator, appeal `status = 'upheld'` | `forbidden` |
| A5 | platform moderator, appeal against `community_remove_member` | `forbidden` |
| A6 | a **second** platform moderator repeats A1 | 1 row, and `action_log` now holds **2** `appeal_read` rows for that post |

A1 also asserts **exactly one** new `action_log` row, with
`action = 'appeal_read'`, `target_type = 'post'`, `target_id` the post id, and
`community_id` the removal's community.

- [ ] **Step 2: Run the arms before the function exists**

Run: the rehearsal script.
Expected: every arm errors with `function civic_spaces.appeal_read_post(uuid) does not exist`.
A rehearsal that passes here is testing nothing.

- [ ] **Step 3: Write the function**

Section 2 of `20261230000800_appeal_read.sql`:

```sql
CREATE OR REPLACE FUNCTION civic_spaces.appeal_read_post(p_appeal_id uuid)
RETURNS TABLE (post_id uuid, title text, body text, created_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = ''
```

Order inside the body, and each line of it is a decision from §5 of the spec:

1. `IF NOT civic_spaces.is_moderator() THEN RAISE EXCEPTION 'forbidden'; END IF;`
2. Read the appeal joined to its `action_log` row into locals: the post id
   (`al.target_id::uuid`), `al.community_id`, `a.status`, `al.action`.
3. Refuse — one `forbidden`, not three distinguishable ones — if the appeal does
   not exist, its status is not `'pending'`, or the action is not
   `'community_remove_post'`.
4. **Log, then return.** `INSERT INTO civic_spaces.action_log (moderator_id,
   action, target_type, target_id, community_id) VALUES (…, 'appeal_read',
   'post', …)`, unconditionally — no `IF NOT EXISTS` day-collapse, Review Focus 2.
5. `RETURN QUERY SELECT p.id, p.title, p.body, p.created_at FROM
   civic_spaces.posts p WHERE p.id = v_post_id;`

Then `REVOKE EXECUTE ON FUNCTION civic_spaces.appeal_read_post(uuid) FROM PUBLIC, anon;`
and `GRANT EXECUTE … TO authenticated;`

- [ ] **Step 4: Run the arms again**

Run: the rehearsal script.
Expected: exit 0, six arms, **zero** `OK - WRONG`. Then re-read production: 0 new
functions, 0 new `action_log` rows, 0 new posts — the rollback held.

- [ ] **Step 5: Assert the two properties source-text cannot drift on**

Assertion 124 in `scripts/check-write-access.mjs`, reading
`20261230000800_appeal_read.sql` with comments stripped:

- the `INSERT INTO civic_spaces.action_log` appears **before** the first
  `RETURN QUERY` in the function body (the admin mirrors' rule: a client that
  abandons the request has still left the trace);
- the body contains `status = 'pending'` and `'community_remove_post'`, and does
  **not** contain `IF NOT EXISTS` (which would re-introduce the day-collapse).

Run: `npm run check:write-access` — expected PASS. Then mutate the SQL to put the
`INSERT` after `RETURN QUERY`, re-run, and confirm 124 goes red; restore.

- [ ] **Step 6: The anon surface is unchanged**

Run: `npm run check:anon-read -- ANON_READ_PUBLIC_PLACE=federal:US`
Expected: 3a still reports **exactly four** anon-executable `SECURITY DEFINER`
functions, 0 FAIL overall.

- [ ] **Step 7: Commit**

```bash
git add supabase/migrations/20261230000800_appeal_read.sql scripts/check-write-access.mjs
git commit -m "feat(20-03): one pending appeal, one post, one logged read"
```

---

### Task 3: The hook — a read is a press, never a render

**Files:**
- Create: `src/hooks/useAppealEvidence.ts`
- Modify: `src/types/database.ts`
- Modify: `src/mocks/modQueue.ts`
- Modify: `scripts/check-write-access.mjs` (assertion 125)

**Interfaces:**
- Consumes: `appeal_read_post(p_appeal_id uuid)` from task 2.
- Produces: `useAppealEvidence(): UseMutationResult<AppealEvidence | null, Error, string>`
  — the variable is the `appeal_id`; and
  `interface AppealEvidence { postId: string; title: string | null; body: string; createdAt: string }`.

- [ ] **Step 1: Write assertion 125**

In `scripts/check-write-access.mjs`. Reading `src/hooks/useAppealEvidence.ts`:
it imports and calls `useMutation`, it does **not** contain `useQuery`, and it
calls `appeal_read_post`. Failure text: a query refetches on focus and on
remount, so the trail would record reads nobody made and the sentence in a
community's History would be false.

- [ ] **Step 2: Run it — watch it fail**

Run: `npm run check:write-access`
Expected: FAIL 125, naming the missing file.

- [ ] **Step 3: Write the hook**

`src/hooks/useAppealEvidence.ts`, in the shape of `useDecideAppeal` in
`src/hooks/useAppeal.ts`: `useMutation`, `.schema('civic_spaces').rpc('appeal_read_post', { p_appeal_id: appealId })`,
mapping the first row to `AppealEvidence` and returning `null` for no row. No
`queryClient.invalidateQueries` — reading changes nothing a cache holds, except
the History, which the moderator is not looking at.

Fixture branch, matching the file's neighbours: when
`!import.meta.env.VITE_SUPABASE_URL`, return `MOCK_APPEAL_EVIDENCE` from
`src/mocks/modQueue.ts`. 🔴 Branch on the **`appealId` argument**, not
unconditionally — the deferred minor from plan 3 is that
`useModerationAction`'s fixture branch ignores its id, which is why the harness
could not see finding C3.

Add `AppealEvidence` to `src/types/database.ts`, beside `ModQueueItem`.

- [ ] **Step 4: Run it — watch it pass**

Run: `npm run check:write-access` → PASS 125.
Run: `npm run build` → green.

- [ ] **Step 5: Commit**

```bash
git add src/hooks/useAppealEvidence.ts src/types/database.ts src/mocks/modQueue.ts scripts/check-write-access.mjs
git commit -m "feat(20-03): the evidence hook is a mutation, so a read is a choice"
```

---

### Task 4: The control, and the words behind it

**Files:**
- Modify: `src/components/ModeratorQueue.tsx`
- Modify: `src/mocks/modQueue.ts`
- Modify: `scripts/shoot-mod.mjs`

**Interfaces:**
- Consumes: `useAppealEvidence` (task 3), `ModQueueItem.item_type`,
  `.content_type`, `.appeal_id`.
- Produces: `data-testid="appeal-read"` (the control) and
  `data-testid="appeal-evidence"` (the block the words land in).

- [ ] **Step 1: Add the second appeal fixture**

`src/mocks/modQueue.ts` holds one appeal item and its `content_type` is
`'user'` — a **member** removal, which is the case where the control must NOT
appear. Add a second appeal item with `content_type: 'post'` and its own
`appeal_id`, plus `MOCK_APPEAL_EVIDENCE` keyed to that id. Both halves are then
reachable in the harness.

- [ ] **Step 2: Write the harness assertions — both halves**

In `scripts/shoot-mod.mjs`, scoped to `data-testid`, never to a tag or a visible
name (a positional selector outlives its element and keeps passing under the old
name):

1. the control is present on the **post** appeal, hit-tests to itself, and the
   sentence beside it names the History;
2. the control is **absent** on the **member** appeal;
3. before the press, the post's body is nowhere in the rendered text;
4. after the press, `appeal-evidence` holds it, and it is visibly a different
   block from the appellant's statement.

- [ ] **Step 3: Run the harness — watch it fail**

Run: `VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= npm run with-dev -- "npm run shoot:mod -- --port {port}"`
Expected: the four new assertions fail; the existing ones still pass.
⚠ The blanked env vars are required — with a `.env.local` in place the app
renders the signed-out welcome screen and the harness asserts about a page that
never loaded.

- [ ] **Step 4: Build the control**

In the appeal branch of the content card in `src/components/ModeratorQueue.tsx`,
below the appellant's statement:

- Rendered only when `item.item_type === 'appeal' && item.content_type === 'post' && item.appeal_id`.
- Label: `Read the removed post`. Beside it, one line:
  `This read is recorded in the community's History.`
- On press, call the mutation with `item.appeal_id`. While it runs, the control
  says so and cannot be pressed twice.
- On success, render `data-testid="appeal-evidence"`: a heading
  `The removed post`, then the title where there is one, then the body. Use the
  existing neutral card vocabulary — **not** the red tint the flagged-content
  card uses, which would say a verdict the moderator has not reached, and not the
  italic quotation style the appellant's statement uses, which would blur the
  evidence into the argument about it.
- On failure, the existing error affordance. The words do not appear.

🔴 No `useEffect`, no auto-open, nothing that reads on mount — Review Focus 1.

- [ ] **Step 5: Run the harness — watch it pass**

Run: `VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= npm run with-dev -- "npm run shoot:mod -- --port {port}"`
Expected: ALL PASS, `MOD=0`. **Look at the shots** — a clean run only proves they
decoded. Check the four-way: light and dark, 1440 and 390.

- [ ] **Step 6: The rest of the suite**

Run: `npm run build` → green.
Run: `npm run check:write-access` → 0 FAIL.
Run: `npm run check:composition` → 0 FAIL.
Run: `VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= npm run guards:browser` → 5/5, `EXIT=0`.

- [ ] **Step 7: Commit**

```bash
git add src/components/ModeratorQueue.tsx src/mocks/modQueue.ts scripts/shoot-mod.mjs
git commit -m "feat(20-03): the decider reads the post, and the community is told"
```

---

## After the plan

- **Nothing is applied and nothing is pushed without Chris's explicit
  authorisation.** `20261230000800_appeal_read.sql` applies **after** 20-02's
  eight migrations, in file order, then `NOTIFY pgrst, 'reload schema'`, then
  `npm run check:anon-read -- ANON_READ_PUBLIC_PLACE=federal:US` and
  `npm run check:grants`.
- Three live assertions after the apply, as 20-02 owes its own three: a community
  moderator is refused; a decided appeal is refused; a read leaves exactly one
  row and the community's History renders the sentence.
- **C is not in this plan.** Its design is §7 of the spec, with five open
  questions that want answering before anyone writes a plan for it. B does not
  depend on C, and C does not change anything B builds — check that rather than
  assume it (§7, question 5).
