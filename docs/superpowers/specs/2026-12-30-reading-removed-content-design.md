# Reading removed content: who may, and on what record

**Status:** design of record for two increments. **B is built next** (plan
`docs/superpowers/plans/2026-12-30-community-consoles-4-the-appeal-read.md`).
**C is specified here and deliberately not planned yet** (§7).

**Parent spec:** `docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md`
— §8.4 (the way out), §8.5 (admin reach). Everything here extends that document
and changes none of its decisions.

**Origin:** finding I5 of the whole-branch review of Phase 20-02 plan 3
(`feat/20-02-the-way-out`), re-graded by Chris on 2026-12-30 into these two
pieces.

---

## 1. The finding, in one sentence

The only person in the system who **cannot** read a removed post is the platform
moderator being asked to decide whether removing it was right.

## 2. What is actually true today — measured 2026-12-30 on `feat/20-02-the-way-out`

A removal sets `posts.is_deleted = true` and records `removed_by` and
`reason_key`. **The words stay in the table.** Who can get them back:

| Reader | Removed post's words | Path |
|---|---|---|
| Any member of that community | **Yes, in full** | `useThread` does `.from('posts').select('*')` with no `is_deleted` filter (`src/hooks/useThread.ts:22`); the slice-member SELECT policy allows the row |
| The author appealing it | Yes | they are a member |
| The community moderator who removed it | Yes | they are a member |
| A signed-out visitor | No | the four public RPCs filter `is_deleted = false` (§8.4, "members-only tombstones for now") |
| Any member, in the **feed** | No | `get_feed_filtered` and `get_boosted_feed_filtered` blank `title`, `body` and `edit_history` server-side |
| An EV **super-admin** | **No** | `admin_community_feed` and `admin_community_post` both return `CASE WHEN p.removed_by IS NULL THEN p.title END` and `… ELSE '' END` for the body |
| The **platform moderator deciding the appeal** | **No** | `get_mod_queue`'s `appeal_items` returns `NULL::text` for `body` and `title`, and its content CTE filters `NOT is_deleted` anyway |

🔴 **The super-admin row is the one that surprises.** There is, today, **no
server path that serves removed words to anyone in an official capacity.** The
only path that serves them at all is the ordinary member thread read — the one
place nothing checks and nothing logs.

So the system does not withhold removed content. It withholds it from the
people with a decision to make, and hands it to everyone else with a link.

## 3. Why that is a problem rather than a quirk

An appeal asks one question: **did these words break this rule?** The decider is
given a reason label from a fixed list (§8.7), whatever note the moderator
typed, and the appellant's own statement.

- **It decides a question of evidence from two summaries of the evidence.** The
  outcome turns on how persuasively the appellant writes and how carefully the
  moderator typed. A moderator who types `spam` wins or loses on that word.
- **§2's fourth consequence does not hold.** The parent spec's claim is that the
  most powerful act is the most legible one. An overruling decided blind is the
  most powerful act and the least examinable.
- **The parent spec already settled the adjacent case the other way.** §8.5:
  *"a flagged post inside a private community already surfaces its body to any
  platform moderator… so the fix is not to restrict it: label each queue item
  with the community it came from, and log the read."* A flagged post's body is
  served to the same moderators, in the same queue, in the same private
  community. The appeal branch is **narrower than the spec**, and the asymmetry
  is the defect: flag the post and a moderator reads it; remove it and appeal,
  and nobody official may.

## 4. The three ways out, and the decision

- **A. Decide blind, and record that as the rule.** Rejected by Chris,
  2026-12-30. It is only coherent if C is also true, and C is not true today: it
  would ship a tombstone whose promise the database does not keep.
- **B. A narrow, logged read for the decider.** **Chosen, built next.** §5.
- **C. Close the member half too.** **Chosen in principle, as its own piece.**
  §7. Not planned yet, and deliberately not folded into B: it changes the core
  thread read path for every slice in the app, and B does not need it.

🔑 **The order is not arbitrary.** B is additive and reversible — one function,
one button, one trail row. C edits the read path behind every thread in the
product. Doing B first means the decider stops ruling blind in days rather than
behind the larger change; doing C first would leave the decider blind while the
rest of the room could still read the post.

---

## 5. B — the appeal read

**One function, one appeal, one logged row.**

`civic_spaces.appeal_read_post(p_appeal_id uuid)` — `SECURITY DEFINER`,
`VOLATILE`, `SET search_path = ''`, revoked from `PUBLIC` and `anon`, granted to
`authenticated`. It returns **one row or none**: the removed post's `title`,
`body`, `created_at`, the author's display name, and the reason the removal was
filed under.

It refuses — `RAISE EXCEPTION 'forbidden'` — unless **all** of:

1. the caller is a platform moderator (`civic_spaces.is_moderator()`);
2. the appeal exists and its `status = 'pending'`;
3. the appealed `action_log` row's action is `community_remove_post`.

**Each condition carries a decision:**

- 🔑 **Platform moderator, not super-admin.** The people who decide appeals are
  platform moderators (`uphold_appeal` / `reject_appeal` authorise on
  `civic_spaces.moderators`). A read only a super-admin could make would leave
  the actual deciders exactly where they are. This is the same tier the flag
  queue already serves bodies to.
- 🔑 **Pending only.** The window is the decision, not forever. A decided appeal
  is a closed matter and re-reading it is admin reach, which has its own route.
- 🔑 **Post removals only.** A member removal has no content to read. The
  function refuses it rather than returning an empty row, so a caller cannot
  mistake "nothing to show" for "nothing was there".
- 🔑 **No `connect.caller_may_write()` gate.** Reading is not a power over
  anyone. This follows the judgement already made for `get_mod_queue` and the
  four admin read mirrors, and recorded in `check:write-access` 111's comment: a
  suspended moderator who can still look but cannot act is the correct shape.
  The gate belongs on `uphold_appeal` and `reject_appeal`, where it already is.

**The read is logged BEFORE the rows are returned**, the way the four admin
mirrors log: a client that abandons the request mid-stream has still left the
trace, and the trace is what makes the reach legitimate rather than merely
available.

```
action_log: action 'appeal_read', target_type 'post', target_id <post id>,
            community_id <the removal's community>, moderator_id <the caller>
```

**Every read is kept, and every read is shown.** 🔑 Unlike `admin_read` and
`queue_read`, an appeal read is **not** collapsed per day on the member-facing
History. The collapse exists because an admin can flood a community's History by
navigating back and forth; an appeal read happens once, behind an explicit
button, against one post under one pending appeal. Collapsing it would hide the
second read of the same post by a different moderator, which is exactly the
thing a community would want to see.

**The sentence a member reads:**

> Empowered.vote read a removed post while deciding an appeal

🔑 **It does not name the EV moderator**, matching `appeal_upheld` and
`appeal_rejected`, which say *"Empowered.vote"* and name only the community
moderator who was overruled. It does not name the post, the author or the
reason: a member reading the History already has the removal's own entry above
it.

**On screen.** The appeal card in the moderator queue gains **one control** and
a sentence saying what pressing it does:

- The control is explicit and the read happens **only** on press. Opening the
  queue must not read anything; a re-render, a refetch or a remount must not
  read anything. This is why it is a **mutation**, not a query.
- The sentence beside it says the read is recorded in the community's History.
- Once read, the words render in a block labelled as the removed post, visibly
  distinct from the appellant's statement beside it — a decider must never
  confuse the evidence with the argument about it.
- It appears **only** on an appeal against a post removal.

**What B does not do:** it does not open the thread, the feed, the roster or any
other post. One post, named by one pending appeal.

---

## 6. B — the verification it owes

- `check:anon-read` 3a: the anon-executable `SECURITY DEFINER` set is still
  **exactly four**. A new DEFINER is anon-callable the moment it is created
  (CLAUDE.md), so the revoke sits beside the `CREATE FUNCTION`.
- A new `check:write-access` assertion enumerating the `action_log` action
  CHECK's values against `historyLine`'s branches. Today nothing does: adding an
  action is enough to make a community's History say *"A moderation action was
  recorded"* about it, silently. This is assertion 110's shape, pointed at the
  History surface instead of the bell.
- Rehearsal arms against production inside `BEGIN … ROLLBACK`, one per refusal:
  a non-moderator, a decided appeal, a member-removal appeal, and the happy
  path — each measured, not inferred.
- `shoot:mod` reaches the new control and reads the words behind it.

---

## 7. C — removal means removed (specified, not planned)

**The claim C makes true:** a post that is deleted or removed does not travel to
a client, whoever asks and however they got the link.

**What it changes.** `useThread` reads `posts` directly with `select('*')`. C
replaces that read with a server-side projection that serves a **tombstone row**
— actor, reason, timestamps — and never the words, for any post with
`is_deleted = true`. The feed RPCs already do exactly this; C is that rule
reaching the one read path that was left out.

**It covers both kinds of absence, and they are not the same thing:**

| | what the row carries | what a reader sees |
|---|---|---|
| **Withdrawn** — the author deleted it | `is_deleted = true`, `removed_by` NULL | *"[Post deleted]"* — nobody acted on them |
| **Removed** — a moderator took it down | `is_deleted = true`, `removed_by` set | the tombstone, naming the remover and the reason |

Today the words of **both** are on the wire. A member who withdraws their own
post has the same expectation as one whose post was removed: that it is gone.

**Why it is its own piece.** `useThread` is behind every thread in the product —
the five geographic slice types, every community, every notification tap, every
shared `/post/:postId` link, and the sibling-shard read. A regression there is
not a feature going dark; it is the forum going dark. It wants its own branch,
its own rehearsal matrix and its own browser run.

**Open questions, for whoever plans C:**

1. **A new DEFINER, or a narrowed `select`?** The feed precedent is a DEFINER
   that blanks server-side. A column-list `select` cannot blank anything — the
   row either comes or it does not — so a DEFINER looks forced. Confirm that
   before writing the plan; a cheaper answer that actually withholds would be
   better.
2. **What happens to a removed post's replies.** §8.4 keeps them. A thread whose
   root is a tombstone still has to render them, and the root's own
   `reply_count` has to stay honest.
3. **The author's own view of their own withdrawn post.** Blanking it for the
   author too is the simple rule and may be the wrong one: an author who deleted
   a post by accident has no other copy. Decide it deliberately rather than
   inheriting it from the implementation.
4. **Edit history.** `edit_history` carries previous bodies. The feed RPCs blank
   it; the thread read does not. Whatever C does to `body` it must do to this,
   or the words come back through the side door.
5. **Does B's function survive C unchanged?** It should — B serves one post to
   one decider by design, and C removes the unofficial path, which makes B the
   only path. Check it rather than assume it.

**What C must not break:** the four public RPCs (unchanged — a removed post is
already absent to a visitor), the sibling-shard read, `locatePost`'s three
answers, and the `unavailable` conflation that keeps "does this post exist" from
being answerable by someone who may not read it.

---

## 8. Anti-goals for both pieces

1. **No surface that serves removed words without writing a row.** If a path
   cannot be logged, it is not a path we add.
2. **No "read the removed content" that happens by arriving.** A read is a press
   with a sentence beside it, or it is not a read anyone consented to record.
3. **No second copy of the forum for moderators.** B returns one post's fields.
   If it grows a feed, a roster or a thread view, the call in §5 was wrong.
4. **Nothing in B or C opens removed content to a signed-out visitor.** §8.4's
   "members-only tombstones for now" is the reversible direction and stays shut.
