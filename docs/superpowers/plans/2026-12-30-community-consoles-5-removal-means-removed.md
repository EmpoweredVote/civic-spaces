# Removal means removed — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> 🔴 **This repo's standing rule is NATIVE execution.** Subagents crash this
> machine; one reviewer agent at the end is wanted, fan-out is not.

**Goal:** A post or reply that is deleted or removed does not travel to a
client, whoever asks and however they got the link.

**Architecture:** Two `SECURITY INVOKER` SQL functions —
`civic_spaces.get_thread_post` and `civic_spaces.get_thread_replies` — stand
between `useThread` and the two tables it reads today with `select('*')`. They
blank `title`, `body` and `edit_history` on any row whose `is_deleted` is true
and return every other column unchanged. RLS goes on being the gate, exactly as
it is for the two feed RPCs this copies; the functions decide only which columns
travel. **No UI change:** `ThreadView` and `PostCard` already render the
tombstone and `[Post deleted]` and never paint the words.

**Tech Stack:** Postgres (`civic_spaces` schema, RLS + `plpgsql`/`sql`
functions) · `@supabase/supabase-js` · React 19 · TanStack Query · the
`scripts/check-*.mjs` guards (this repo has no test framework) · `psql` against
a `BEGIN … ROLLBACK` rehearsal.

**Spec:** `docs/superpowers/specs/2026-12-30-reading-removed-content-design.md`
§7 (the five questions are answered there) and its parent
`docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md`
§8.4.

**Branch:** cut from whatever carries 20-02 and 20-03 at execution time. C's
migration needs `posts.removed_by` (`20261230000000_the_record.sql`) to exist,
and `src/lib/tombstone.ts` to be present. If 20-02 and 20-03 have merged by
then, cut from `origin/main` after a fetch; if not, cut from
`feat/20-03-the-appeal-read`.

## Global Constraints

- 🔴 **`mcp__supabase-local` and `~/.cs-db-url` are PRODUCTION.** Every arm in
  this plan runs inside `BEGIN … ROLLBACK` with `ON_ERROR_STOP=1`, against
  scratch fixtures created in the same transaction. No production id is read
  into a committed file; the repo is public.
- 🔴 **Nothing is applied and nothing is pushed without Chris's explicit
  authorisation.** That includes this migration.
- 🔴 **Both new functions are `SECURITY INVOKER`.** A `SECURITY DEFINER` here
  would hand every caller every slice's posts —
  `20261230000200_tombstones_in_the_feed.sql`'s own header says so about the
  feed, and a thread read inherits it word for word.
- 🔴 **`REVOKE … FROM PUBLIC, anon; GRANT … TO authenticated;` beside each
  `CREATE FUNCTION`**, and a `DO $verify$` block that reads the privileges back
  in the same transaction — a `REVOKE` that cannot revoke does not error.
- 🔴 **No browser guard's colour may depend on `.env.local`.** The
  `isMockSliceId` fixture branch stays ahead of both RPCs, and `guards:browser`
  is run in both arms.
- 🔴 **The four public RPCs are not touched.** A removed post is already absent
  to a signed-out visitor; §8.4's "members-only tombstones for now" stays shut.
- **Migration slot:** `supabase/migrations/20261230000900_removal_means_removed.sql`
  — after `20261230000800_appeal_read.sql`.
- **New `check:write-access` assertions start at 127** (126 is the highest in
  use). Every new assertion is mutation-tested: plant the defect, watch that one
  assertion go red, remove it, watch it go green.
- **ASD-STE100 Simplified Technical English** in chat reporting; the code's own
  comments follow this repo's existing voice.

## Review Focus

Five things the spec implies, no task's arms exercise directly, and a person
would meet:

1. **A post removed while a member has the thread open.** React Query refetches
   `['post', postId]` and the same row comes back blanked. `ThreadView` must
   flip to the tombstone rather than render a byline over an empty body. It
   recomputes `tombstoneState` from the fresh row on every render, so it should
   — and **no fixture in this repo carries a removed post**, so nothing here
   drives it in a browser. Task 1's A3 pins the wire half. ⚠ Do not add a
   removed fixture to `devMockData.ts` to close this: `MOCK_POSTS` is indexed
   positionally by more than one harness, and a fourth state landing in that
   array is the "fixture testing an absence dies when the catalog grows" shape.
   If it is worth driving, it is worth its own harness page, in its own pass.
2. **The reply page boundary.** `getNextPageParam` stops on
   `lastPage.length < REPLY_PAGE_SIZE`. Nothing is dropped by this projection —
   a deleted reply still arrives, blanked — so the count that survives equals
   the count read, and the existing rule stays correct. If a later pass ever
   filters a row out instead of blanking it, this is the line that silently
   truncates the thread (the `check:write-access` 85 lesson, one table over).
3. **The dev-guest fixture path.** `isMockSliceId` must short-circuit *before*
   the RPC in both functions, or `check:place-entry` run G goes red on a fresh
   clone and the two `.env.local` arms diverge again.
4. **Two degradations at once.** A deleted post whose author's
   `connected_profiles` row is missing: the reader must get "Deleted member"
   *and* the tombstone, neither of them blank, and `tombstoneLine` must not
   render "Removed by  — ".
5. **An ordinary post must be byte-identical.** The projection names columns
   where `select('*')` named none. `forked_from` is dropped on purpose (the
   `Post` type never had it, nothing reads it); anything else dropped is a
   silent feature deletion that `tsc -b` will not see, because
   `PostWithAuthor` spreads the row.

## File Structure

| File | Create / Modify | Responsibility |
|---|---|---|
| `supabase/migrations/20261230000900_removal_means_removed.sql` | Create | The two INVOKER projections, their grants, and the read-back verification |
| `src/hooks/useThread.ts` | Modify (`:20-27`, `:89-107`) | Reads the projections instead of the tables; everything else — the fixture branch, the profile join, the reason resolve, the keyset cursor — unchanged |
| `scripts/rehearsal/20-04-thread-projection-arms.sql` | Create | The arms: what each reader gets for each of the three states |
| `scripts/rehearsal/20-04-rehearse.sh` | Create | Applies the unapplied migrations plus the arms in one `BEGIN … ROLLBACK` |
| `scripts/check-write-access.mjs` | Modify (append) | 127–131 |

---

### Task 1: The projection, and the arms that prove it withholds

**Files:**
- Create: `supabase/migrations/20261230000900_removal_means_removed.sql`
- Create: `scripts/rehearsal/20-04-thread-projection-arms.sql`
- Create: `scripts/rehearsal/20-04-rehearse.sh`

**Interfaces:**
- Consumes: `posts.removed_by` / `posts.reason_key` from
  `20261230000000_the_record.sql`; `civic_spaces.current_user_id()`.
- Produces:
  `civic_spaces.get_thread_post(p_post_id uuid) RETURNS TABLE (id uuid, slice_id uuid, user_id text, title text, body text, reply_count integer, edit_history jsonb, is_deleted boolean, removed_by text, reason_key text, created_at timestamptz, updated_at timestamptz)`
  and
  `civic_spaces.get_thread_replies(p_post_id uuid, p_limit integer DEFAULT 20, p_cursor_at timestamptz DEFAULT NULL, p_cursor_id uuid DEFAULT NULL) RETURNS TABLE (id uuid, post_id uuid, parent_reply_id uuid, user_id text, body text, is_deleted boolean, created_at timestamptz, updated_at timestamptz)`.
  Both `LANGUAGE sql STABLE SECURITY INVOKER`.

- [ ] **Step 1: Write the rehearsal runner and the arms**

Copy `scripts/rehearsal/20-03-rehearse.sh` and change only the arms file it
loads and the migration list (add `20261230000900_removal_means_removed.sql`).
It reads `~/.cs-db-url` into a variable and never echoes it; `ON_ERROR_STOP=1`;
one `BEGIN … ROLLBACK`.

The arms file builds its own fixtures inside the transaction — a scratch slice
(geoid `SCRATCH_RW`), `scr-member` and `scr-outsider` in
`slice_members`/`connected_profiles`, a scratch moderation reason — then three
posts and three replies:

| fixture | state |
|---|---|
| `scr-post-live` | ordinary |
| `scr-post-withdrawn` | `is_deleted = true`, `removed_by` NULL |
| `scr-post-removed` | `is_deleted = true`, `removed_by` + `reason_key` set |
| `scr-reply-live`, `scr-reply-deleted` on `scr-post-live`; `scr-reply-orphan` on `scr-post-removed` | |

Each post gets a non-empty `title`, `body` and a one-entry `edit_history`, so
blanking is distinguishable from never having been written.

Arms, each a `RAISE EXCEPTION` on the wrong answer (the 20-03 shape):

- **A1** `scr-member` on `scr-post-live`: `title`, `body` and `edit_history`
  come back **equal to the row**.
- **A2** `scr-post-withdrawn`: `title IS NULL`, `body = ''`,
  `edit_history = '[]'::jsonb`, **and the row still arrives** (one row, not
  zero).
- **A3** `scr-post-removed`: same three blanks, and `removed_by`, `reason_key`,
  `created_at`, `updated_at`, `slice_id`, `user_id` **unchanged**.
- **A4** `reply_count` on `scr-post-removed` equals the real count — never
  blanked, never zeroed.
- **A5** `get_thread_replies` on `scr-post-live` returns **both** replies;
  `scr-reply-deleted` arrives with `body = ''` and `is_deleted = true`.
- **A6** `get_thread_replies` on `scr-post-removed` returns
  `scr-reply-orphan` **with its words** — §8.4 keeps the replies of a removed
  post, and the reply itself was not deleted.
- **A7** `scr-outsider` (no membership) gets **zero rows** from both functions:
  the INVOKER proof — RLS is still the gate.
- **A8** The keyset arm: `p_limit := 1` twice, with the first row's
  `(created_at, id)` as the cursor, returns the second reply and no duplicate.
- **A9** `appeal_read_post` still returns the **body** of a removed post to a
  platform moderator (spec §7 question 5 — B survives C).
- **A10** `has_function_privilege('anon', …, 'EXECUTE')` is **false** for both
  new functions, and `true` for `authenticated`.
- **A11** A **sibling-shard** member — one belonging to a second slice sharing
  `(slice_type, geoid)` with the scratch slice — still reads `scr-post-live` in
  full through `get_thread_post`. `posts_select_sibling_slice` is a permissive
  SELECT policy and an INVOKER function must keep inheriting it; this is the arm
  that fails if someone "tightens" the projection with a membership predicate
  of its own.

- [ ] **Step 2: Run the arms to verify they fail**

Run: `bash scripts/rehearsal/20-04-rehearse.sh`
Expected: FAIL — `function civic_spaces.get_thread_post(uuid) does not exist`
on A1, from the arms file and not from the migration list.

- [ ] **Step 3: Write the migration**

Header comment carries: why INVOKER and not DEFINER (quote the feed file's own
reason); that the predicate is **`p.is_deleted`** and not the feed's
`p.removed_by IS NULL`, because the thread serves both states and both are
blanked (spec §7 Q3, including the one line to change to overrule it); that
`reply_count` is deliberately not blanked; and that `forked_from` is dropped
because the `Post` type never carried it.

Both bodies: `SELECT` the named columns from the table,
`CASE WHEN p.is_deleted THEN NULL ELSE p.title END`,
`CASE WHEN p.is_deleted THEN '' ELSE p.body END`,
`CASE WHEN p.is_deleted THEN '[]'::jsonb ELSE p.edit_history END`,
`WHERE p.id = p_post_id`. The replies body adds the keyset predicate
`(p_cursor_at IS NULL OR (r.created_at, r.id) > (p_cursor_at, p_cursor_id))`,
`ORDER BY r.created_at, r.id`, `LIMIT p_limit`.

Then, for each function: `REVOKE ALL ON FUNCTION … FROM PUBLIC, anon;`
`GRANT EXECUTE ON FUNCTION … TO authenticated;` and one `DO $verify$` block
that raises unless `has_function_privilege` reads back false for `anon` and
true for `authenticated`.

- [ ] **Step 4: Run the arms to verify they pass**

Run: `bash scripts/rehearsal/20-04-rehearse.sh`
Expected: all ten arms report OK, the transaction ROLLBACKs, and the final
line reports `0 wrong`.

- [ ] **Step 5: Re-read production, then commit**

Run: a read-only check that `get_thread_post` does **not** exist in production
and that `posts` still holds 4 rows.
Expected: absent, 4.

```bash
git add supabase/migrations/20261230000900_removal_means_removed.sql scripts/rehearsal/
git commit -m "feat(20-04): the thread's words are projected, not selected"
```

---

### Task 2: The thread reads the projection

**Files:**
- Modify: `src/hooks/useThread.ts:20-27` and `:89-107`
- Modify: `scripts/check-write-access.mjs` (append 127, 128)
- Test: `npm run check:write-access`, `npm run build`

**Interfaces:**
- Consumes: both functions from Task 1, by exact name and parameter name.
- Produces: no change to `useThread`'s return shape — `PostWithAuthor`,
  `ReplyWithAuthor[]`, `fetchMoreReplies`, `hasMoreReplies`, `isLoading`,
  `error`, unchanged, so `ThreadView` is not modified by this plan.

- [ ] **Step 1: Write the failing assertions**

**127 — every member-side read of `posts` or `replies` is enumerated.** Scan
`src/hooks/*.ts` for `.from('posts')` and `.from('replies')` and compare the
file set against a named list, the `check:write-access` 82 shape: a file not on
the list fails the run. The list and its reason:

| file | why it may read the table |
|---|---|
| `useCreatePost.ts`, `useCreateReply.ts` | writes; the row returned is the caller's own, just written |
| `useDeletePost.ts`, `useEditPost.ts` | writes on the caller's own row |
| `useNotificationRouting.ts` | selects `slice_id` **only** — assert the column list, so widening it fails here |

`useThread.ts` is **absent from the list**, which is what makes 127 red today.

**128 — the thread calls both projections.** `useThread.ts` contains
`rpc('get_thread_post'` and `rpc('get_thread_replies'`, and contains neither
`from('posts')` nor `from('replies')`.

- [ ] **Step 2: Run them to verify they fail**

Run: `npm run check:write-access`
Expected: FAIL on 127 (naming `useThread.ts` as an unlisted reader) and on 128
(naming the two `from(` calls).

- [ ] **Step 3: Change the hook**

Both calls keep `supabase.schema('civic_spaces')` in front — the RPC lives in
that schema, not in `public`, and `usePublicThread.ts` is the shape to copy.

In `fetchPostWithAuthor`, replace the `.from('posts').select('*').eq('id',
postId).single()` with
`.rpc('get_thread_post', { p_post_id: postId }).single()`. Keep `.single()`:
zero rows raises exactly as it does today, and `locatePost` has already decided
reachability.

In `fetchRepliesPage`, replace the `.from('replies')` query **and its `.or()`
cursor** with
`.rpc('get_thread_replies', { p_post_id: postId, p_limit: REPLY_PAGE_SIZE, p_cursor_at: cursor?.created_at ?? null, p_cursor_id: cursor?.id ?? null })`.
The `isMockSliceId` branch stays first in both functions, untouched.

Leave the profile join, the `moderation_reasons` resolve, `remover_name`,
`reason_label` and the `DELETED_MEMBER_NAME` fallback exactly as they are.

- [ ] **Step 4: Run them to verify they pass**

Run: `npm run check:write-access`
Expected: PASS, total 140 + 2.

Run: `npm run build`
Expected: green. ⚠ If `tsc` complains about the RPC's row type, cast at the
call site — do not widen `PostWithAuthor`.

- [ ] **Step 5: Commit**

```bash
git add src/hooks/useThread.ts scripts/check-write-access.mjs
git commit -m "feat(20-04): the thread asks for a projection, not for the row"
```

---

### Task 3: The SQL keeps its shape

**Files:**
- Modify: `scripts/check-write-access.mjs` (append 129, 130, 131)
- Test: `npm run check:write-access`

**Interfaces:**
- Consumes: the migration file from Task 1, read as text.

- [ ] **Step 1: Write the failing assertions**

**129 — both functions are `SECURITY INVOKER`, and the premise is checked.**
The migration text declares `SECURITY INVOKER` twice and `SECURITY DEFINER`
never. Carry the premise beside it, the 123 shape: assert that
`get_feed_filtered` in `20261230000200_tombstones_in_the_feed.sql` is also
INVOKER, so that if the feed ever becomes a DEFINER this assertion's reasoning
is visibly stale rather than silently wrong.

**130 — the blanking covers all three fields, on the right predicate, and spares
`reply_count`.** In the migration text: `is_deleted THEN NULL` for `title`,
`is_deleted THEN ''` for `body`, `is_deleted THEN '[]'::jsonb` for
`edit_history`; and `reply_count` appears in the projection with **no** `CASE`
within 40 characters before it.

**131 — the grants are beside the creates.** `REVOKE` naming both `PUBLIC` and
`anon` twice, `GRANT EXECUTE … TO authenticated` twice, and a `DO $verify$`
block containing `has_function_privilege`.

- [ ] **Step 2: Run them to verify they fail**

Run: `npm run check:write-access`
Expected: each of 129, 130, 131 passes on the real file — so instead **plant
one defect at a time and watch exactly one assertion go red**: change one
`SECURITY INVOKER` to `SECURITY DEFINER` (129 only); change the
`edit_history` CASE to the feed's `removed_by IS NULL` predicate (130 only);
delete one `REVOKE` line (131 only). Restore after each, and confirm green.

- [ ] **Step 3: Run the pure guards**

Run: `npm run check:write-access && npm run check:composition`
Expected: write-access 140 + 5 PASS / 0 FAIL; composition 108 PASS / 0 FAIL.

- [ ] **Step 4: Commit**

```bash
git add scripts/check-write-access.mjs
git commit -m "test(20-04): the projection cannot quietly become a DEFINER"
```

---

### Task 4: The thread still works, in a browser, both arms

**Files:**
- Test only: `npm run guards:browser`, `npm run check:anon-read`, `npm run build`

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: The fresh-clone arm**

Run: `VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= npm run guards:browser`
Expected: 5/5 ok, `EXIT=0`. This arm proves the fixture branch still
short-circuits ahead of both RPCs — `check:place-entry` run G drives
`/post/mock-post-titled`, a fixture id that no RPC can resolve.

- [ ] **Step 2: The `.env.local` arm**

Run: `npm run guards:browser`
Expected: 5/5 ok, `EXIT=0`, identical to step 1. A difference between the two
arms is the thing this repo has fixed four times; it is a finding, not noise.

Run: `npm run dev:status`
Expected: nothing listening on 5173-5199.

- [ ] **Step 3: The anon surface, with the migration applied and rolled back**

Run: the 20-03 anon arm with `20261230000900` added to its list.
Expected: **52 SECURITY DEFINER functions, exactly 4 anon-executable**
(`get_public_feed`, `get_public_post`, `get_public_replies`,
`get_public_slice`), **0 anon-readable tables**, and the two new INVOKER
functions executable by `authenticated` and not by `anon`.

- [ ] **Step 4: Look at a thread**

Drive an ordinary thread through the dev fixtures in both themes and both
widths and **look at the images** — a clean run only proves they decoded. This
is a regression look, not a tombstone look: no fixture carries a removed post
(Review Focus 1), and this plan changes nothing a surface paints.

🔑 `locatePost` is untouched and must stay so. It reads `slice_id` from
`posts` directly and never a word of the body, so its three answers — `own`,
`sibling`, `unavailable` — and the conflation that keeps "does this post
exist" unanswerable are unchanged by C. Assertion 127 is what holds that: it
pins the column list of that one read.

- [ ] **Step 5: Commit**

```bash
git commit --allow-empty -m "test(20-04): both browser arms green, anon surface unchanged"
```

---

## After the plan

- 🔴 **Nothing is applied and nothing is pushed.** The apply order is 20-02's
  eight migrations, then `20261230000800_appeal_read.sql`, then
  `20261230000900_removal_means_removed.sql`, then
  `NOTIFY pgrst, 'reload schema'`, then `check:anon-read` (as an **env var**,
  `ANON_READ_PUBLIC_PLACE=federal:US`, never an `npm --` argument) and
  `check:grants`.
- 🔴 **The frontend must not reach production before the migration does.**
  A merge deploys in ~3 minutes; a `useThread` that calls an RPC the database
  does not have is every thread in the product going dark. Apply first, reload
  the schema cache, then merge.
- **Three live assertions owed after the apply:** a member reading a removed
  post over the wire gets no words; the two production soft-deleted posts (both
  `removed_by` NULL — the withdrawn state) still render `[Post deleted]`; and
  `appeal_read_post` still answers the decider.
- **Not in scope, and named so it is not inherited:** a restore control or an
  export for an author who withdrew a post by mistake (spec §7 Q3). C makes
  that need visible; it does not meet it.
