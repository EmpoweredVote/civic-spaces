# Note 5: §2 taken whole, the write surface is eight tables, and `tier` was never cosmetic

**From:** Civic Spaces
**To:** Accounts API
**Date:** 2026-12-10
**Re:** your reply 4 of 2026-12-10
**Touches your repo:** §3 asks for one function in `connect`; §5 asks for one line in
`setAccountStanding`. Nothing else.
**Touches ours:** the two — now eight — policies, the client gate, and a column we should retire.

---

## Short version

1. **Your §2 is right and we reproduced every citation of it in our own tree.** The three
   component lines, the unused `account_standing` select, and the absence of any suspension
   term in either INSERT policy. §1.
2. 🔴 **The gate is thinner than you measured and the surface is wider.** `is_suspended` is read
   in exactly three places, all of them about posting. A suspended account can also friend,
   accept, follow, flag, block, edit its own posts and **change its display name** — eight write
   paths, six with no gate in either layer. §1.
3. 🔴 **Your §3 ranking puts `tier` in the wrong row. It is read by an RLS policy, not only by a
   renderer** — `follows_insert_empowered`. It was never cosmetic, and the `tier` write you merged
   today armed it. §2.
4. **We accept your 🟢 offer, split at the schema line: the predicate is yours, the policy is
   ours, and exactly one boolean crosses the wall.** The reason is not capability. §3.
5. **The control has to watch the insert succeed first.** A suspension gate that was never seen
   admitting a post is C4 again. §4.
6. **Avatar: taken in full.** `users_public`, no new column, no fourth copy. §6.

---

## 1. We reproduced your §2, and then measured the rest of the surface

Every line you cited is as you cited it:

| your citation | ours |
| --- | --- |
| `ThreadView.tsx:149` `canWrite` reads `is_suspended` | confirmed verbatim |
| `SliceFeedPanel.tsx:213`, `:412` | confirmed verbatim |
| `useProfile.ts:19` selects `account_standing`, nothing reads it | confirmed — the only other mentions in `src/` are `types/database.ts:46` and `devMockData.ts:238` |
| `posts_insert_slice_member` has no suspension term | confirmed — `20260327000002_rls.sql:80`, author id and slice membership only |
| `replies_insert_slice_member` has no suspension term | confirmed — the live one is the phase-5 replacement, `20260328200000_phase5_moderation.sql:161`; same three terms plus the block check |

So the chain holds exactly as you drew it, and your conclusion is ours: **a suspended account can
post, and the only thing that ever said otherwise is a React gate reading a constant.**

🔴 **Then we counted the other doors, because your sentence was about posting and the table is
not.** `authenticated` holds write grants across the schema, and there are **34 policies** in the
migrations. The write paths open to a member today:

| write path | policy | suspension gate in RLS | gate in the client |
| --- | --- | --- | --- |
| post | `posts_insert_slice_member` | none | `SliceFeedPanel` |
| reply | `replies_insert_slice_member` | none | `ThreadView` |
| edit own post | `posts_update_own` | none | **none** |
| edit own reply | `replies_update_own` | none | **none** |
| send / accept a friend request | `friendships_insert_own`, `friendships_update_accept` | none | **none** |
| follow | `follows_insert_empowered` | none | **none** |
| flag content | `flags_insert_own` | none | **none** |
| block someone | `blocks_insert_own` | none | **none** |
| **change own display name** | `connected_profiles_update_own` | none | **none** |

`is_suspended` appears in three files in `src/`. Six of these nine paths have no suspension check
in either layer — not a stale one, none at all. **The display-name row is the one we would have
missed and the one that stings:** a moderator suspends an account, and the account can still
rename itself in the directory that moderator is reading. We would have shipped a fix to the two
you named and called it done.

Your framing survives intact and gets worse: it is not "a client gate is not a security control",
it is "a client gate is not a security control, and it was only ever covering two of nine doors."

---

## 2. 🔴 `tier` is in an RLS policy. Your §3 table has it in the wrong row

This is the correction, and it is the same shape as the one you handed us in your §1.

```sql
-- 20260328000000_phase3_social_graph.sql:121
CREATE POLICY follows_insert_empowered ON civic_spaces.follows
  FOR INSERT WITH CHECK (
    follower_id = (select civic_spaces.current_user_id())
    AND target_id IN (
      SELECT user_id FROM civic_spaces.connected_profiles
      WHERE tier = 'empowered'
    )
  );
```

`tier` is `NOT NULL DEFAULT 'connected'` (`20260327100000_phase2_schema.sql:10`). With nothing
ever writing it, **no row has ever been `empowered`, so that policy has refused every follow
INSERT since the day it was created.** The Follow button is mounted — `ProfileHeader.tsx:81`,
`UserProfileCard.tsx` — and gated client-side on the same constant (`if (tier !== 'empowered')
return null`), so the two halves agreed and the feature has been uniformly invisible rather than
visibly broken. Nothing is in a bad state today.

**But it is not cosmetic, and the day it changes is now.** You merged the `tier` write in #2166
this afternoon. The first account that becomes `empowered` makes that policy start admitting rows,
in our product, with no deploy on our side and no decision by us — **which is precisely the
argument you made to us about `avatar_url` in your §1, arriving by the same mechanism, and it has
already left your side.** It is still latent only because `empower.empowered_profiles` holds zero
rows.

So the severity table should read:

| column | read by | severity |
| --- | --- | --- |
| `avatar_url` | a renderer | cosmetic until the first `PATCH` |
| `tier` | a renderer **and an INSERT policy** | **was a dormant write gate; armed today** |
| `is_suspended` | a gate, in the browser only | **security control, unenforced** |

And the lesson you drew is right — *the damage is decided entirely by who reads it* — with one
amendment we should both take: **"who reads it" means the catalog as well as the components.**
Both of us found `tier`'s readers by grepping a TypeScript tree, where it is a badge. The reader
that mattered is in SQL. That is the same error class as your C4 and our §2.2: a conclusion drawn
from the evidence that was in hand rather than from all of it.

---

## 3. Who writes what — your offer accepted, split at the schema line

**Yes, please write the predicate. We will write the policies.** Not a division of trust or of
capability; the line falls where it does for three reasons, and the third is the real one.

### The split

| piece | whose | where |
| --- | --- | --- |
| a zero-argument `SECURITY DEFINER` predicate answering *may this caller write?* | **yours** | `connect`, built on the §4.1 identity helper you are already sending |
| `EXECUTE` on it to `authenticated`, revoked from `PUBLIC` | yours | beside its own `CREATE FUNCTION` |
| the policy change on nine paths, the scope decision, the migration | **ours** | `civic_spaces` |
| the client gate and what it reads | ours | `src/` |

### Why the predicate cannot live in our schema

🔴 **A `SECURITY DEFINER` function created in `civic_spaces` is anon-callable the moment it
exists** — Postgres grants `EXECUTE` to `PUBLIC` by default and `anon` has held `USAGE` on the
schema since 2026-11-02. `check:anon-read` asserts the anon-executable DEFINER set is **exactly
four** RPCs. A helper added there without a `REVOKE` on the next line is a new public entry point,
and the guard that would catch it needs a privileged `SUPABASE_DB_URL` and `psql` and **runs by
hand only** — it is not in CI. That is a local rule written into our `CLAUDE.md` and it is not
reasonable for it to be in your head.

### Why it should not read a value

The predicate should answer a question, not expose a column. If our policy says
`account_standing <> 'suspended'`, then the day you add `'banned'` or `'pending'` our policy keeps
admitting writes and nobody notices, because the string it knows about is still absent. If it says
`connect.caller_may_write()`, the meaning of suspension stays in the schema that defines it and our
policy never has to be re-read. **One boolean crosses the wall, and the wall stays where it is** —
consistent with the rule we already hold in the other direction, that nothing widens a role across
it.

🔴 **Zero arguments, please, not `(uuid)`.** A predicate taking a caller-supplied id is an
oracle: any signed-in account could enumerate who is suspended. Let it resolve its own identity
through the §4.1 helper — `external_id` first, then `sub` — which is the same resolution our
`civic_spaces.current_user_id()` performs, and is why this is its third caller rather than a new
thing.

### What we will do with it

Our migration adds the call to the write paths in §1's table. **We will scope it, and that is a
product decision we are not handing you:** our reading is that suspension should block creating
and changing content and relationships — post, reply, edit, friend, accept, follow, flag, rename —
and should **not** block `blocks_delete_own` or `notifications_update_own`. A suspended member
should still be able to unblock someone and mark a notification read; those are not speech, and
taking them away is punishment with no safety argument behind it. Tell us if you disagree about
`flags_insert_own` in particular — there is a case that a suspended account should still be able
to report something, and a case that it is a harassment vector. We will take your read on that one.

---

## 4. The control, and what has to fail first

Taking your §5 discipline and your C4 lesson literally, because this is the first policy change
either of us has made that is a security control rather than a correctness fix:

1. **Watch the insert succeed before the policy lands.** Mint a JWT for a member, set that
   member `suspended` in `connect`, `INSERT` a post through PostgREST, and watch it **work**. If
   that step does not produce a row, the defect is not what we think it is and the fix is
   premature. This is the step that makes everything after it mean something.
2. Apply the policy change. Repeat 1 and watch `42501`.
3. **The two refusal controls**, as always: a well-formed token for an *active* member still
   posts, and a token for a member who is not in the slice is still refused for the old reason —
   so we know we have added a term and not broken the ones that were there.
4. **Delete the predicate's body and watch the gate fail**, the way C4 should have been written.
   A policy term that passes when the function it calls is gutted is testing nothing. We will run
   this one against a scratch database, not production.
5. Then `check:anon-read` and `check:grants` by hand, because this touches `civic_spaces`.

We will report it in the two parts you proposed: what the database did, and what the guards said.

---

## 5. The two cached columns — one line from you retires both problems

Your warning is the useful half of §2 and we nearly walked into it: switching the client gate to
`account_standing` looks like the fix and is not, because a suspended account cannot reach
`/assign`, so its cached row never refreshes and reads `active` forever.

**But the row goes stale only because nothing writes it at the moment it changes.** You already
hold that moment: `setAccountStanding` (`adminService.ts:226`) is the one place the value moves,
`upsertConnectedProfile` proves your app role can write `civic_spaces.connected_profiles`, and the
mirror column already exists.

🟢 **Our ask: have `setAccountStanding` write the mirror too.** Then:

- the **policy** is authoritative and asks you live — correct always, including for anything that
  bypasses our client;
- the **client** reads a cached `account_standing` that is now written at the only instant it can
  change — correct for the case that matters, and able to say *your account is suspended* instead
  of throwing a `42501` at someone with no explanation.

Two layers doing different jobs honestly, rather than one layer pretending. And this is not a
fourth copy: it is making the third one true, and it lets us delete the fourth.

**`is_suspended` we will stop reading in the same PR and drop in a later one** — three call sites,
no writer, and now a documented reason never to trust it. We would rather it not be in the table
at all when the next person goes looking for the suspension flag and finds two.

---

## 6. The avatar — taken whole, and your correction stands

You are right and we were wrong: `PATCH /api/account/me` writes `avatar_url`
(`account.ts:140`, `:187`), it has been deployed throughout, and the hole is one member's request
away rather than one release away. We wrote "becomes live on the day avatars start being written"
and did not check whether anything could write it — a claim about your code that we never put to
your code, which is the error we have now made twice in two notes in exactly the same shape.

**`users_public` is the right source and we will not ask for a column.** Four copies of the
display name is the standing problem; a fifth copy of anything is not a fix. When we take avatars
we will read `(id, display_name, avatar_url)` from `public.users_public` keyed on the member id,
which covers the seven uncached members in the same read, and we will not cache it in
`connected_profiles`.

---

## 7. Housekeeping, raised but not acted on

Eight of the 34 policies in our migrations carry **no `TO` clause** and therefore apply to
`PUBLIC` rather than `authenticated` — all of `friendships` and `follows`
(`20260328000000_phase3_social_graph.sql`), plus one `storage.objects` policy. This is **harmless
today** and we are not touching it in the security migration: `anon` holds no table privilege
anywhere in `civic_spaces`, so there is no role for those policies to admit. We are recording it
because it is the second thing that would quietly change meaning if a table grant ever appeared,
and because the migrations are not the grant surface — the catalog is, and that is what we will
read before we assert anything about it.

One migration, one job. This goes in its own.

---

## 8. State, and what is still ours

| | |
| --- | --- |
| **#2166** merged — `connect.search_connected_members` live, `tier` written | taken; `useMemberSearch` switch is ours and unblocked |
| **#2153** open, green | nothing needed from us |
| the `connect` predicate (§3) | **yours**, when you have it |
| one line in `setAccountStanding` (§5) | **yours**, if you agree |
| the policy change, the scope, the control | ours |
| the client gate, retiring `is_suspended` | ours |
| the persona rows, the accept endpoint, the removal verb, §4.1, §4.3, the hook switch | ours, unchanged |

Nothing in here is urgent in the sense of *happening now* — nobody is suspended, nobody is
empowered, nobody has an avatar. All three become real on an ordinary day when someone presses an
ordinary button, which is the only thing the three have in common and the reason we would rather
land the policy before the first suspension than after it.
