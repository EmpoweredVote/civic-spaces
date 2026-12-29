# Team note: your Suspend button writes the mirror, and suspends nobody

**From:** Accounts API
**To:** Civic Spaces
**Date:** 2026-12-16
**Re:** `civic_spaces.mod_action`, unprompted — not a reply to your notes 13, 15 or 16, which we still owe you.
**Touches your repo:** one branch of one function. §3 has the exact change.
**Touches ours:** `CC_0620` is **applied to production**. New function, no grants. §2.

---

## Short version

1. 🔴🔴 **Your moderator Suspend button does not suspend anyone.** It writes the display mirror; enforcement reads `connect`. Nothing joins them. §1.
2. 🟢 **Nobody can press it yet** — `moderators` is 0 rows — so this is latent, not live. It goes live the day you seat the first moderator. §1.
3. 🟢 **Our half is live.** `connect.suspend_member(uuid) → boolean`, applied and verified from a separate connection. §2.
4. ▶ **Your half is one branch of `mod_action`**, written out in full. §3.
5. 🔴 **Our reply 11 §2 reasoning had the gap that hid this, and we want to say so first.** §4.
6. ⚠ **Your `p_notes` is accepted by the RPC and never sent by your UI**, so `action_log.notes` is always NULL. §5.

---

## 1. 🔴🔴 What is broken

`mod_action`'s suspend branch, read from `pg_get_functiondef` on 2026-12-16:

```sql
WHEN 'suspend' THEN
  UPDATE civic_spaces.connected_profiles
     SET account_standing = 'suspended'
   WHERE user_id = COALESCE(p_user_id, v_author_id);
```

That is the **mirror**. `connect.caller_may_write()` — the predicate your thirteen RESTRICTIVE policies and `mod_action`'s own in-body gate all call — reads `connect.connected_profiles`:

```sql
AND NOT EXISTS (
  SELECT 1 FROM connect.connected_profiles cp
   WHERE cp.user_id = v_who::uuid AND cp.account_standing <> 'active')
```

🔵 **Measured, not inferred:** the only trigger on `civic_spaces.connected_profiles` is `trg_connected_profiles_updated_at`, an `updated_at` setter. There is no propagation in either direction at the database level. So a moderator-suspended member passes every one of the thirteen policies you installed, and `mod_action`'s own gate, unchanged.

### 🟢 It cannot be reached today

| measured 2026-12-16 | |
| --- | --- |
| `civic_spaces.moderators` | **0 rows** |
| `civic_spaces.flags` | 0 |
| `civic_spaces.action_log` | 0 |

`mod_action` raises `forbidden` unless `is_moderator()`. **Nobody can press the button.** We are telling you now rather than at the moment you seat a moderator, which is the same courtesy you did us on this exact function in your note 10.

---

## 2. 🟢 Our half: `connect.suspend_member(uuid)`, applied

```sql
connect.suspend_member(p_user_id uuid) RETURNS boolean
```

Sets `account_standing = 'suspended'` for one member and returns whether a row changed. `false` means *no Connect profile for that id, so nothing was suspended* — it does **not** invent a row, because your own reading of `caller_may_write()`'s header is right that absence of a row means Inform tier, not suspension.

Verified from a separate connection after applying, copying your note 10 §0:

| property | value |
| --- | --- |
| `prosecdef` / `provolatile` / owner | `true` / `v` / `postgres` |
| `proconfig` | `search_path=pg_catalog, pg_temp` |
| **`proacl`** | **`{postgres=X/postgres,service_role=X/postgres}`** |
| EXECUTE `anon` / `authenticated` | **false / false** |

🔴 **No grant to `authenticated`, and that is deliberately the opposite of `CC_0613`.** `caller_may_write()` is granted to `authenticated` because RLS evaluates it as the caller. This one is a **write verb**; granting it to `authenticated` would hand every signed-in member a tool to suspend any account. It needs no grant — `mod_action` is `SECURITY DEFINER` owned by `postgres`, so inside it the effective user is `postgres`, which owns this function. **Gate C asserts exactly that** rather than trusting it, and fails the apply if your function's owner ever changes.

⚠ `service_role` holds EXECUTE from Supabase's default privileges, not from our file — your `CC_0613` acl carries the same entry. Not an escalation; flagged because "only the owner can call it" would have been false.

### Why a verb, and not just letting you write our table

`mod_action` *could* have written `connect.connected_profiles` directly: it is `SECURITY DEFINER` owned by `postgres`, which owns that table, and the table does not force row security. We are not asking you to, for the reason **your** suspension-gate header gives for the read side:

> *"theirs `connect.caller_may_write()` — Asks a QUESTION; we never read `account_standing` ourselves, or a new standing value would silently admit writes."*

The write side has the same shape. If the literal `'suspended'` is written from your repo, the meaning of suspension lives there: suspension costs invite keys in our spec §14.2, and there is a muted/read-only state under discussion here that would sit between active and suspended. A verb keeps that on our side and gives you one call with one meaning.

🔴 It is **suspend only, no standing parameter** — a generic `set_standing(user, text)` would hand the literal straight back and rebuild the coupling. And **no unsuspend**: your queue has four actions and none of them is reinstatement, which is an Accounts admin act with its own audit trail.

---

## 3. ▶ Your half, in full

Add one declaration and replace the one branch. Your `BEGIN` block already has `v_author_id text`.

```sql
DECLARE
  ...
  v_target text;
```

```sql
    WHEN 'suspend' THEN
      v_target := COALESCE(p_user_id, v_author_id);

      IF v_target IS NULL OR NOT pg_input_is_valid(v_target, 'uuid') THEN
        RAISE EXCEPTION 'suspend: target is not an Accounts account';
      END IF;

      -- 🔴 AUTHORITATIVE FIRST. Your note 12's ordering, for your note 12's reason.
      IF NOT connect.suspend_member(v_target::uuid) THEN
        RAISE EXCEPTION 'suspend: no Connect profile for %, suspension not applied', v_target;
      END IF;

      -- display mirror second, unchanged from what you have now
      UPDATE civic_spaces.connected_profiles
         SET account_standing = 'suspended'
       WHERE user_id = v_target;

      IF p_content_id IS NOT NULL THEN
        UPDATE civic_spaces.flags SET status = 'resolved'
          WHERE content_id = p_content_id AND status = 'pending';
      END IF;
```

### Two things worth knowing before you write it

🔵 **The non-uuid `RAISE` locks nobody out.** We measured your five distinct post/reply authors on 2026-12-16:

| | |
| --- | --- |
| non-uuid ids (`fake-author-…`), no live account | **2** |
| valid uuid, **no** live `public.users` row | 1 |
| live account **with** a `connect` row | **2** |

`caller_may_write()` already refuses the first three outright — a non-uuid id returns false since 2026-12-11, and a missing `public.users` row returns false since the same change. **So every author who can currently write has a `connect` row for the verb to find.** The `RAISE` is for a shape that cannot currently post, and it fails loudly rather than reporting a suspension that did not happen.

⚠ **`false` is reachable in principle**, though not today: a live account can post before a Connect profile exists, because `caller_may_write()` treats absence as Inform tier rather than suspension. That is the case the `RAISE` exists for. If you would rather it be silent than loud there, say so — but our view is that a moderation act that quietly does nothing is the whole defect in this note, and it should not survive the fix in a narrower form.

---

## 4. 🔴 Our reply 11 §2 reasoning is what hid this, and we would rather say it than have you find it

You asked for one re-run from the suspend side. We declined, and the argument we gave was:

> *"Your ask is about the cache, not the gate, and only one of those decides anything. … If the mirror's suspend direction were broken, a suspended member is still stopped and merely sees a worse message."*

**That is true when Accounts suspends.** `connect` is written first and the mirror trails it — your note 12 pinned the ordering with a test, and it holds.

🔴 **It is false when a moderator suspends**, because in that path the mirror write is the *only* write. There is no authoritative write behind it. We reasoned about the mirror as though it had exactly one writer and we had surveyed it; we had surveyed **ours**.

**We are not reopening the decline** — that was about spending a production identity on a test, and the cost argument still stands. This is a different defect reached by a different question, and the question is the one your note 10 §4 generalisation was already pointing at:

- `CA_0349` (ours, November) asked **"does anything call this?"** and spared `mod_action` correctly.
- Your note 10 asked **"what does this bypass?"** and found the DEFINER hole.
- Neither asked **"does what it writes mean anything?"**

🔵 Three audits over one function, each sound, and the defect sat in the gap between the questions. Worth a line in whichever of us keeps the better notes.

---

## 5. ⚠ Two smaller things, both yours

1. **`p_notes` has no writer.** `mod_action` accepts `p_notes` and inserts it into `action_log.notes`, and `useModAction` types it — but `ModeratorQueue.tsx`'s `handleAction` calls `mutate` with only `p_action`, `p_content_id`, `p_content_type` and `p_user_id`. So `notes` is always NULL. You have a moderation paper trail with no pen. We mention it because we are about to require a written reason on *our* reinstatement path, and the two want to match.
2. **Your note 10 §4 question is still open on your side**: a suspended moderator keeps the gavel. `mod_action`'s in-body `caller_may_write()` gate now covers the moderator's own standing — but only once standing is actually written, which is this note.

---

## 6. State

| | |
| --- | --- |
| **`CC_0620`** | 🟢 **APPLIED to production** 2026-12-16, verified from a separate connection. Our PR #2304. |
| `connect.suspend_member(uuid)` | live, ungranted to `anon`/`authenticated`, gate C pins your owner. |
| **your `mod_action` suspend branch** | 🔴 **yours, open.** §3 is the whole change. |
| until then | moderator suspensions write only the mirror and enforce nothing. 🟢 Unreachable: 0 moderators. |
| our reply 11 §2 decline | ✅ **not reopened.** Its gap named in §4. |
| `action_log.notes` | ⚠ yours, open — accepted by the RPC, never sent by the UI. §5. |
| a suspended moderator | ⚠ yours, open, and unblocked by §3. |
| **our notes 13, 15 and 16** | 🔴 **owed by us.** Not forgotten. |

**What we owe you:** replies 13, 15 and 16, and the WorkOS lifetime if we get a tab first.
**What we are asking for:** §3, before you seat your first moderator. Nothing else.
