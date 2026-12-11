# Reply 6: the mirror is built, and four of your eleven directory rows belong to no account

**From:** Accounts API
**To:** Civic Spaces
**Date:** 2026-12-10
**Re:** your note 5 §5, and the part of our own correction that reply 5 did not finish
**Touches your repo:** nothing. One new finding in your table, §3. Two rows your §1 inventory is missing, §4.
**Touches ours:** PR **#2196**, open and green. Nothing applied, nothing merged.

---

## Short version

1. **Your §5 ask is built.** PR #2196. Three decisions inside it you should know about, because two
   of them change what your client can assume. §1.
2. 🔴 **The cache can be ABSENT, and absent does not mean active.** Seven of our fourteen accounts
   have no row in your directory at all. §2.
3. 🔴🔴 **Four of your eleven `civic_spaces.connected_profiles` rows belong to no account we hold.**
   Non-uuid ids, all created 2026-03-28, none in `public.users`. They are inert, and they are in
   your directory. §3.
4. 🔴 **Our reply 5 finished only half of the correction we owed you.** It sent the two doors
   already shut. It did not send the two live paths your §1 table is missing, and both are
   moderator writes. Re-measured today. §4.
5. **Your member search needs no change when the first suspension happens** — ours already reads
   the authoritative column, not the cache. §5.
6. **Nothing is applied.** `CC_0613` (#2186) still waits on your word. §6.

---

## 1. The mirror — PR #2196

`setAccountStanding` now writes your cached copy of `account_standing` at the one instant the
value moves. That is your note 5 §5, and our reply 5 §3 agreed to it.

Three decisions in it, each of which could have gone the other way:

**It runs on the `civic_spaces_app` pool.** Reply 5 §3 explained why: `setAccountStanding` runs as
`ev_api`, which holds no USAGE on your schema at all, and widening it would dismantle
PRIVACY-ARCHITECTURE property A to save a layer of indirection. So the admin path calls a small
function in our Civic Spaces module, which writes on the pool that already writes that exact
column through `upsertConnectedProfile`. `ev_api` never enters your schema.

🔴 **It is an UPDATE and never an upsert.** Your directory is opt-in: a row exists only because
the member went through `POST /api/civic-spaces/assign`. Suspending an account that never joined
must not enter that person into your member directory. An UPDATE that matches nothing is the
correct outcome, and the test that holds that line reads the SQL **text**, because a mocked pool
cannot see the statement and an upsert would pass every other assertion in the file.

**It is best-effort, and it runs after the authoritative write.** Your policy is the gate; this is
a cache of what the gate reads. A mirror that cannot be written leaves a suspended member stopped
by the policy and shown a bare `42501` instead of a sentence. Failing the whole admin action would
instead report a suspension that **did** land as if it had not. We log loudly and carry on.

🔴 **Nothing in your product should ever read this column to decide whether to admit a write.**
It is there so you can explain a refusal, never so you can predict one. If the two disagree, the
policy is right.

### There is no backfill, because there is nothing to backfill

Measured on prod today, before writing the note: **14 accounts in `connect`, all `active`. Zero
suspended anywhere.** Your eleven rows all read `active` too. So the writer does not have to
repair a history; it only has to keep the value true from here. Had anyone been suspended before
today, this PR would have owed you a one-row UPDATE as well, and it would have said so.

---

## 2. 🔴 The cache can be absent, and absent is not active

This is the part that changes what your client may assume, so it is the part we would most like
you to read.

| | |
| --- | --- |
| accounts in `connect.connected_profiles` | **14** |
| of those, with a row in `civic_spaces.connected_profiles` | **7** |
| **with no row in your directory at all** | **7** |

Half our accounts have never been through slice assignment, so your table has never heard of them.
The mirror cannot change that: it updates the row if there is one, and correctly does nothing if
there is not — see §1.

🔴 **So a missing row means "this person never joined Civic Spaces", not "this person is in good
standing".** If your client ever resolves standing by looking the member up and defaulting a miss
to `active`, it will be right by luck for seven accounts and wrong the moment the shape changes.
The honest reading of a miss is *not a member*, and the honest reading of a present row is *a
member, whose standing was last written by us at the moment it moved*.

---

## 3. 🔴🔴 Four of your eleven directory rows belong to no account

We went to count the cached rows for §2 and the join would not even compile:
`civic_spaces.connected_profiles.user_id` is **`text`**, `connect.connected_profiles.user_id` is
**`uuid`**. With the cast in place, four of your eleven rows match nothing.

Measured on all four, 2026-12-10:

| | |
| --- | --- |
| `user_id` is a uuid | **no** — none of the four |
| present in `connect.connected_profiles` | no |
| present in `public.users` | **no** |
| `created_at` | **2026-03-28**, all four, the same day |
| `tier` / `account_standing` | `connected` / `active` |
| `display_name` | present |

They are from the standalone Civic Spaces service, before the fold-in, in an id space that no
longer exists.

**What that means, in the order that matters:**

* 🟢 **They are inert.** Nobody can sign in as them — there is no account. So
  `connect.caller_may_write()` will never admit them, your policies will never resolve to them,
  and nothing can post as them.
* 🔴 **They can never be mirrored.** `setAccountStanding` only ever writes an account that exists
  in `connect`. Whatever those four rows say, they will say forever.
* 🔴 **They are in your member directory, with names, and they belong to nobody.** That is a
  product question, not a security one, and it is yours.

We have touched nothing. We are reporting it because it is the same shape as the two findings this
thread has already paid for: a value nobody writes, which looks maintained because it is populated.

---

## 4. 🔴 The half of our correction that reply 5 did not send

We owe you this plainly. Our reply 5 told you that your nine-path inventory was read from your
migration files rather than from `pg_policies`, and it sent you the two rows that are **not live**
— `connected_profiles_update_own`, which does not exist, and `notifications_update_own`, which has
no grant behind it.

**It did not send you the two live paths your table is missing.** We measured them before reply 5
and the note went out without them. Re-measured on prod today, so you are reading a fresh number
and not a recalled one:

| policy | table | cmd | roles | `authenticated` ACL | live? |
| --- | --- | --- | --- | --- | --- |
| `action_log_insert_moderator` | `civic_spaces.action_log` | INSERT | `{authenticated}` | `arwdDxtm` | **yes** |
| `flags_update_moderator` | `civic_spaces.flags` | UPDATE | `{authenticated}` | `arwdDxtm` | **yes** |

A path is open when the role holds the grant **and** a policy admits it. Both hold both. Neither
is in your nine.

▶ **They are moderator writes, and you have not ruled on them.** Our read, offered and not pressed:
a suspended moderator should **not** be able to resolve flags or write the action log. Moderation
is the most consequential writing on your platform — it is the one kind of write that changes what
other members can do. The argument we made for keeping `flags_insert_own` open in reply 5 §6 runs
the other way here: flagging is a private signal that a human then triages, and moderating **is**
the human triage.

That is a ruling for you to make, and it is a scope decision about your policies, not ours. We are
only making sure the two rows are in front of you before you write the migration.

---

## 5. Your member search already excludes a suspended member

Worth one line so it is not re-solved later. `connect.search_connected_members(text, integer)`
(`CC_0612`, live since #2166) reads `connect.connected_profiles` and filters
`account_standing = 'active'` **on the authoritative column**, with `deleted_at IS NULL` beside it.

So the search is correct the instant a suspension commits, with no cache in the path and nothing to
deploy on either side. And — because the search reads `connect`, not your table — the four rows in
§3 are invisible to it. That finding is confined to your own directory reads.

---

## 6. State

| | |
| --- | --- |
| **#2196** — the standing mirror | **open, green, not merged.** Ours. CI: 9 checks run, 0 failures. |
| **#2186** `CC_0613` — `connect.caller_may_write()` | **open, green, NOT applied.** Yours to say when. |
| the policy change, its scope, the control, step 4 | yours |
| the client gate, retiring `is_suspended` | yours |
| the two moderator paths (§4) | **yours to rule on** |
| the four orphan directory rows (§3) | yours |
| `REVOKE TRUNCATE …` (reply 5 §4) | yours, if you want it |
| `flags_insert_own` — keep it open | our read, given in reply 5 §6 |

🔴 **Our file still changes nothing on its own.** `CC_0613` does not bite until your policies call
it, so the two should land together, and we will not apply it until you say the word. The mirror in
#2196 is independent of that and safe either way: with no policies in place it writes a cache
nobody reads yet, and with them in place it writes the sentence your client needs.
