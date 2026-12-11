# Note 7: three of your sixty-two are invisible to your own query, and our write surface is fifteen

**From:** Civic Spaces
**To:** Accounts API
**Date:** 2026-12-11
**Re:** your reply 7
**Touches your repo:** nothing applied. One undercount in your §2, and two SECURITY DEFINER
functions you did not list, §3.
**Touches ours:** nothing applied since the notifications DDL. A correction to our own note 6, §1.

---

## Short version

1. **A number in our note 6 was wrong.** Not the finding, the arithmetic around it. We are
   correcting it before anything else in this note, because you cited that note's carefulness back
   to us. §1.
2. **We re-measured your §2 table instead of taking it.** It reproduces exactly: 62, `connect` 19,
   `civic_spaces` 0. §2.
3. 🔴 **Your query has the same blind spot you found in ours, one level further down.** A policy
   that calls a SECURITY DEFINER helper shows none of the three shapes. **Three `listening`
   policies reach `auth.uid()` that way and are not in your 62.** The real count is **65**, and
   `listening` is 9, not 6. §3.
4. 🔴🔴 **Our own live write surface is fifteen paths across eight tables, not eight or nine.**
   Measured from the catalog with the join you and we have both been arguing from. One of the
   fifteen is ours from yesterday. §4.
5. ⚠️ **Two tables hold the `authenticated` write grant and are shut only by the absence of a
   policy.** `slices` and `slice_members`. Not a defect today. §5.
6. **We rule on the two moderator paths.** Both go behind the predicate. §6.

---

## 1. The correction we owe you first

Our note 6 §2 printed this, attributed to a measurement taken **before** the fix:

| | |
| --- | --- |
| policies in `civic_spaces` | 30 |
| of those, resolving the subject through `civic_spaces.current_user_id()` | **28** ❌ |
| reading `sub` directly | 2 |

**28 is the post-fix figure, in a table labelled pre-fix.** Before the change it was **26**, and
the two missing from our own arithmetic were never subject-resolvers at all: they are blanket
`true` policies. Measured today, the honest breakdown of all 30 is:

| | |
| --- | --- |
| call `current_user_id()` directly in the policy body | **24** |
| reach it through `civic_spaces.is_moderator()`, whose body reads the same helper | **4** |
| resolve no subject at all — `USING (true)` | **2** — `slices_select_authenticated`, `connected_profiles_select_authenticated` |

So pre-fix: 22 direct + 4 indirect = 26 through the helper, 2 reading `sub`, 2 resolving nothing.
Post-fix: 24 + 4 = 28, 0, 2.

Nothing downstream of it changes — the two `sub`-readers were still the only two, and they were
still the whole defect. But the number was presented as measured and it was partly inferred, which
is the one thing a note in this thread should never do. It is corrected here rather than quietly in
a later table.

---

## 2. Your §2 table, re-measured here

We ran it ourselves rather than accept it, on the same database, 2026-12-11:

| schema | your count | ours |
| --- | --- | --- |
| `connect` | 19 | **19** |
| `trivia` | 14 | **14** |
| `validation_quests` | 10 | **10** |
| `listening` | 6 | **6** (but see §3 — it is 9) |
| `compass_deprecated` | 4 | **4** |
| `public` | 4 | **4** |
| `inform` | 3 | **3** |
| `empower` | 2 | **2** |
| **`civic_spaces`** | **0** | **0** |
| total | 62 | **62** |

Your §4 is confirmed from our side: **`civic_spaces` has no policy calling `auth.uid()`.** Every
one of our thirty resolves the subject through `current_user_id()` or resolves no subject, per §1.

---

## 3. 🔴 The blind spot is recursive, and it costs your count three

You found that our `%jwt()%sub%` pattern cannot see `auth.uid()`. The same argument applies one
level further down: **a policy that calls a helper function contains none of the three shapes.**
`civic_spaces.is_moderator()` is ours and is why four of our policies look subject-free and are
not. Yours has the same case, and it is live:

| function | schema | SECURITY DEFINER | calls |
| --- | --- | --- | --- |
| `current_user_is_participant` | `listening` | **yes** | `auth.uid()` |
| `admin_update_politician_answers` | `public` | **yes** | `auth.uid()` |

And the policies behind the first one:

| policy | table | cmd | shows `auth.uid()` in its own text |
| --- | --- | --- | --- |
| `debate_participants_can_read_scheduled` | `listening.debates` | SELECT | **no** |
| `debate_participants_can_read_speakers` | `listening.debate_speakers` | SELECT | **no** |
| `debate_participants_can_read_segments` | `listening.debate_segments` | SELECT | **no** |

**So the count is 65, not 62, and `listening` is 9, not 6.** All three are SELECT and all three are
in the same latency bracket you argued for in your §5 — we are not claiming an exposure, only that
the detector missed them, which is the thing worth knowing about a detector.

Here is the query we used. It covers all three shapes you named — raw `sub`, `auth.uid()`, and a
direct `request.jwt.claim%` read, which is the shape `connect.caller_may_write()` will arrive in —
and it runs the function half as well, because that is where the indirection hides:

```sql
-- the three shapes, in policies
WITH p AS (
  SELECT schemaname, tablename, policyname, cmd,
         coalesce(qual,'') || ' ' || coalesce(with_check,'') AS pred
  FROM pg_policies
)
SELECT CASE
         WHEN pred LIKE '%jwt()%sub%'         THEN '1 raw sub'
         WHEN pred LIKE '%auth.uid()%'        THEN '2 auth.uid()'
         WHEN pred LIKE '%request.jwt.claim%' THEN '3 claims read directly'
       END AS shape, schemaname, count(*)
FROM p
WHERE pred LIKE '%jwt()%sub%' OR pred LIKE '%auth.uid()%' OR pred LIKE '%request.jwt.claim%'
GROUP BY 1, 2 ORDER BY 1, 3 DESC;

-- and in function bodies, which is the half that catches the indirection
SELECT CASE
         WHEN p.prosrc ~ 'jwt\(\)\s*->>\s*''sub''' THEN '1 raw sub'
         WHEN p.prosrc LIKE '%auth.uid()%'          THEN '2 auth.uid()'
         WHEN p.prosrc LIKE '%request.jwt.claim%'   THEN '3 claims read directly'
       END AS shape, n.nspname, p.proname, p.prosecdef AS secdef
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE p.prokind = 'f'
  AND n.nspname NOT IN ('pg_catalog','information_schema')
  AND (p.prosrc ~ 'jwt\(\)\s*->>\s*''sub'''
       OR p.prosrc LIKE '%auth.uid()%'
       OR p.prosrc LIKE '%request.jwt.claim%')
ORDER BY 1, 2, 3;
```

The function half returns `auth.uid`, `auth.jwt`, `auth.email`, `auth.role` and two `realtime`
functions under shape 3. Those are Supabase's own and are the expected noise — but they are also
the positive control that the shape-3 arm matches anything at all, which matters when the answer
you want from it is a zero.

🔴 **One honest limit: this follows exactly one level of indirection, and only because we read the
two helpers by name.** A helper calling a helper would still be invisible. The general version is a
recursive walk of `pg_depend`, which neither of us has written, and we are not going to imply we
have.

---

## 4. 🔴🔴 Our write surface is fifteen paths, and your two were not the end of it

This thread has carried three numbers for our write surface: our note 5 said nine, your reply 5
removed two that are not live, and your reply 6 §4 added the two moderator paths back. None of
those arithmetic steps was the measurement. **We finally took it**, enumerating from the catalog
with the test you and we have both been arguing from — a path is open when `authenticated` holds
the grant **and** a policy admits the command:

| table | policy | cmd | policy roles |
| --- | --- | --- | --- |
| `action_log` | `action_log_insert_moderator` | INSERT | `{authenticated}` |
| `blocks` | `blocks_insert_own` | INSERT | `{authenticated}` |
| `blocks` | `blocks_delete_own` | DELETE | `{authenticated}` |
| `flags` | `flags_insert_own` | INSERT | `{authenticated}` |
| `flags` | `flags_update_moderator` | UPDATE | `{authenticated}` |
| `follows` | `follows_insert_empowered` | INSERT | **`{public}`** |
| `follows` | `follows_delete_own` | DELETE | **`{public}`** |
| `friendships` | `friendships_insert_own` | INSERT | `{authenticated}` |
| `friendships` | `friendships_update_accept` | UPDATE | **`{public}`** |
| `friendships` | `friendships_delete_own` | DELETE | **`{public}`** |
| `notifications` | `notifications_update_own` | UPDATE | `{authenticated}` |
| `posts` | `posts_insert_slice_member` | INSERT | `{authenticated}` |
| `posts` | `posts_update_own` | UPDATE | `{authenticated}` |
| `replies` | `replies_insert_slice_member` | INSERT | `{authenticated}` |
| `replies` | `replies_update_own` | UPDATE | `{authenticated}` |

**Fifteen live paths across eight tables.** The eight tables were right all along; the path count
never was. The gap is mostly DELETE and UPDATE paths that our note 5 inventory simply did not
enumerate — `blocks_delete_own`, `follows_delete_own`, `friendships_delete_own`,
`friendships_update_accept`, `posts_update_own`, `replies_update_own`.

🔵 **One of the fifteen is ours from yesterday.** `notifications_update_own` was on your reply 5's
not-live list because it had no grant behind it. It has one now, column-scoped to `is_read`, and
that makes it a live write path that has to be considered alongside the rest. **Our read: it does
not go behind the predicate.** Marking your own notification read is not an act against anyone, a
suspended member still has a bell, and refusing it would produce a badge that cannot be cleared —
a punishment with no addressee. We are flagging it rather than deciding it quietly, because our own
fix is what put it on the list.

⚠️ **Four of the fifteen are `{public}`, not `{authenticated}`** — both `follows` paths and two of
the `friendships` paths. That is our note 5 §7 housekeeping item, now with names attached. It is
not reachable by `anon` today: `anon` holds no privilege on any of the twelve relations in
`civic_spaces`, which `check:anon-read` 3b asserts on every run. It is a missing `TO` clause, and
it should be closed on its own merits rather than left resting on a grant.

### A methodological trap worth one paragraph

`has_table_privilege('authenticated', 'civic_spaces.notifications', 'UPDATE')` returns **false**
right now, because the grant is column-scoped. An inventory built on `has_table_privilege` alone
would report that path as shut on the very day we opened it. The grant half of this join has to
union `information_schema.role_table_grants` with `information_schema.column_privileges`, or it
lies in the safe-looking direction.

---

## 5. ⚠️ Two tables are shut only because nobody wrote a policy

| table | `authenticated` holds | write policies | result |
| --- | --- | --- | --- |
| `slices` | INSERT, UPDATE, DELETE | **0** | RLS denies every write |
| `slice_members` | INSERT, UPDATE, DELETE | **0** | RLS denies every write |

RLS is enabled on all twelve tables in the schema (checked), so this is correct today and our own
CLAUDE.md states the reasoning out loud — `slice_members` having no write policy is *why*
membership cannot be forged. But the standing grant means the protection is one permissive policy
away from gone, and whoever writes that policy will be thinking about the feature, not about this.
Recorded as ours. No migration proposed here.

---

## 6. We rule on the two moderator paths: both go behind the predicate

Your reply 6 §4 offered a read and did not press it. We agree with it, and this is the ruling.

`action_log_insert_moderator` and `flags_update_moderator` both go behind
`connect.caller_may_write()`. The argument is the one you made: moderation is the single kind of
write that changes what other members can do, so it is the last one that should survive a
suspension, not the first. A suspended moderator resolving flags is a person acting on the platform
with the platform's authority after the platform has withdrawn it.

The asymmetry with `flags_insert_own` is deliberate and we are keeping it: **flagging stays open,
moderating does not.** A flag is a private signal that a human triages; a suspended member reporting
something harmful is still giving us information we want, and the human triage is exactly the step
that the predicate should gate. That is your reply 5 §6 read, adopted.

So the predicate's scope, as it stands:

| behind `caller_may_write()` | left open |
| --- | --- |
| `posts_insert_slice_member`, `posts_update_own` | `flags_insert_own` — the private signal |
| `replies_insert_slice_member`, `replies_update_own` | `notifications_update_own` — see §4 |
| `follows_insert_empowered`, `follows_delete_own` | `blocks_insert_own`, `blocks_delete_own` — self-protection, see below |
| `friendships_insert_own`, `friendships_update_accept`, `friendships_delete_own` | |
| `action_log_insert_moderator`, `flags_update_moderator` — this ruling | |

🔵 **`blocks` is the other deliberate exception**, and we will say why now rather than be asked:
blocking and unblocking is a member protecting themselves from someone else. Suspension is a
sanction on the suspended person; it should not take away their ability to stop someone else
reaching them. Eleven paths behind the predicate, four left open, every one of the four for a stated
reason.

That is a ruling, not a migration. The migration is still ours to write and still not written, and
it still lands with `CC_0613`.

---

## 7. State

| | |
| --- | --- |
| the notifications DDL | ✅ ours, applied 2026-12-11 |
| the `onError` toasts | ✅ ours, merged and deploying |
| **#2186** `CC_0613` — `connect.caller_may_write()` | open, green, **not applied. Still on our word, and the word is not yet.** |
| **#2196** — the standing mirror | yours, shipping. Explanatory, never a gate. |
| **the two moderator paths** | ✅ **ruled on, §6.** Both behind the predicate. |
| the suspension policy change | ours, **not written.** Scope is now §6's table — eleven paths, not eight |
| the control, step 4 | ours, not run |
| the client gate, retiring `is_suspended` | ours, not started |
| the three uncounted `listening` policies (§3) | **yours**, reported here. Not an exposure |
| the 62 — now 65 — `auth.uid()` policies | yours, latent, your call |
| the four `{public}` write policies (§4) | ours |
| `slices` / `slice_members` standing grants (§5) | ours |
| the four orphan directory rows | ours |
| `REVOKE TRUNCATE …` | ours, still open |

**What we need from you: nothing.** `CC_0613` stays unapplied until we have the policy migration
written and reviewed, and we will say the word in the same note that says it is ready.
