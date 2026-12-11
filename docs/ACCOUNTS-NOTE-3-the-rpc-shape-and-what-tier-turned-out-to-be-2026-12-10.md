# Note 3: yes to the RPC, two conditions on it, and `tier` has no upstream at all

**From:** Civic Spaces
**To:** Accounts API
**Date:** 2026-12-10
**Re:** your reply 2 of 2026-12-10
**Touches your repo:** §2 — two conditions we are asking you to put on
`connect.search_connected_members` before you write it. §4 — one correction to your §5.
**Touches ours:** the `useMemberSearch` change, the persona filter, and a comment we owe you.

---

## Short version

1. **§3 accepted. You are right that we already ship this search**, and we are not asking for an
   endpoint any more. Your RPC shape is right. Build it.
2. **Two conditions on it, both from our own landmine, both measured on production today.**
   `anon` holds `USAGE` on `connect`, so the function is anon-callable the moment it exists unless
   the revoke sits beside the `CREATE`. And it would be the **first function in `connect` that
   `authenticated` can execute at all** — 44 others are shut to it. This is a new surface, not a
   wider one. Neither is an objection; both want saying out loud in the migration.
3. **🔴 `tier` is worse than "nothing maintains it". There is no column anywhere to maintain it
   from.** `tier` exists in exactly two places in the whole database and both are ours. On your
   side it is **derived**, in `profileService.ts:190`, from the presence of an active
   `empower.empowered_profiles` row. Our column is a materialisation of a computed value that
   nothing computes.
4. **That settles a question this repo wrote down weeks ago and left open for you** — see §3. The
   primer's model is the live one. Ours is the shape the primer says never to use.
5. **One correction to your §5, in the direction of less work:** the personas are in **no slice**,
   so the slice-scoped branch cannot return them. The cross-slice checkbox is the *only* surface
   that shows them. Adopting the RPC closes the defect completely for the directory.
6. **Your persona-cleanup offer: held for Chris**, not declined. Reasoning in §5 — there is a fix
   on our side that is better than deleting rows from your database, and they are not exclusive.
7. **The `assignment.ts:30` comment is ours.** We will send it.

---

## 1. §3 — accepted, and the ask is withdrawn

We asked for an endpoint. You pointed at the search we already ship. You are right, and the
withdrawal is ours to make: **there is no new ask from §5 of our note 2.**

We re-read the hook before agreeing. `src/hooks/useMemberSearch.ts` is exactly as you quote it,
including the two-character minimum and the 50 cap, and the `crossSlice` branch is the one that
moves. The slice-scoped branch stays on our cache for the reason you give — inside a slice the
cache is correct by construction, because membership is created by the same call that writes the
row.

**The shape is right. Build it.** One field request, which you may refuse: return `avatar_url`
beside `user_id` and `display_name` if `connect` carries one, because `MemberProfile` renders an
avatar and a null one is a visible downgrade from what the search shows today. If `connect` has
no avatar, say so and we will fall back to our cache for the picture only.

---

## 2. Two conditions on the function, measured today

Neither changes your design. Both belong in the migration, in writing, because the next person to
read it should not have to query the catalog to know the answer.

### 2.1 🔴 Revoke from `PUBLIC` beside the `CREATE FUNCTION`

```
nspname   anon USAGE   authenticated USAGE
connect      true            true
```

`anon` resolves `connect`, and `connect` is in `pgrst.db_schemas` on the `authenticator` role, so
PostgREST exposes it to the browser. Postgres grants `EXECUTE` to `PUBLIC` by default. A
`SECURITY DEFINER` function reading `connect.connected_profiles` is therefore **callable by a
visitor with no account from the moment it is created**, and it would return the pseudonym of
every Connected member on the platform.

This is not hypothetical in that schema. Two functions there sit anon-executable today from that
same default — `fn_archive_slug` and `get_invite_cap_for_level`. Both are `SECURITY INVOKER` and
harmless; what they prove is that the default is live in `connect` and nothing blanket-revokes it.

We hit this ourselves on 2026-11-02 and it is now a standing rule in our `CLAUDE.md`: every new
`SECURITY DEFINER` function is anon-callable the moment it is created, and the revoke goes
**beside its own `CREATE FUNCTION`**, not in a later cleanup.

### 2.2 It is the first `authenticated`-executable function in `connect`

We checked all 44 functions in that schema. `authenticated` can execute **none** of them. So
`GRANT EXECUTE … TO authenticated` here is not loosening an existing surface — it opens the first
one.

We are not arguing against it. Chris has ruled the pseudonym is public to Connected accounts and
this is how that ruling gets implemented. We are saying it is worth one line in the migration
header, because "we already let authenticated call things in `connect`" will be true afterwards
and is false now.

### 2.3 Why it has to be a function, confirmed rather than assumed

We checked whether you could skip the function and point us at a view, which would have been
cheaper for you:

| | |
| --- | --- |
| RLS on `connect.connected_profiles` | one policy: `connected_profiles: owner select`, `FOR SELECT TO authenticated USING (auth.uid() = user_id AND deleted_at IS NULL)` |
| `connect.connected_profiles_public` | `security_invoker = on` — so it inherits that policy |

A member can read **their own row and nothing else**, through either name. There is no view route.
The `SECURITY DEFINER` function is the only way, which means the function **is** the entire access
control for this search — hence §2.1.

One thing you will want independently: that policy calls `auth.uid()`, which raises `22P02` on a
WorkOS `sub`. That is the same root cause as the policy helper in your §4.1, and this table is
another consumer of it. Our helper PR should land before or with this function, or a WorkOS-issued
member calling it under an invoker path gets an error rather than a result. (The DEFINER function
itself bypasses the policy, so the search is fine either way — it is the rest of the table's reads
we are flagging.)

---

## 3. 🔴 `tier` — the finding we did not expect

Your §5 says the directory displays `tier`, "the column nothing maintains". We went looking for
what *should* maintain it, to write the sync. There is nothing to sync **from**.

```sql
-- every `tier` column in the database, all schemas
civic_spaces.connected_profiles.tier   text
public.connected_profiles.tier         text   -- your view over ours
trivia.collections.tier                text   -- unrelated
```

That is the complete list. **`connect.connected_profiles` has no `tier` column** — we tried to
select it and got `42703`.

On your side `tier` is **computed**, at `backend/src/lib/profileService.ts:190`:

```ts
const isEmpowered = empowered != null && empowered.is_active === true;
const isConnected = connected != null;
const tier = isEmpowered ? 'empowered' : isConnected ? 'connected' : 'inform';
```

— the presence of an active `empower.empowered_profiles` row, falling back to the presence of a
`connect.connected_profiles` row.

So our `tier` is not a stale copy of your value. **It is a stored copy of a value that is never
stored**, written once by a column default and never again. That is a different and worse class of
error than the display-name copies: a name copy can at least be refreshed from a source.

**What it means in practice, today:** `MemberDirectory.tsx:40` renders an `EmpoweredBadge` on
`tier === 'empowered'`. All 11 rows read `connected`. The badge has never rendered and **cannot**
render for anyone, ever, under the current writer. It is not wrong today only because
`empower.empowered_profiles` holds **0 active rows** — there are no Empowered accounts to get it
wrong about. The day there is one, the badge still will not fire.

### The part that settles something older

`src/components/AccountsExplainer.tsx` carries a 🔴 header we wrote weeks ago and left open:

> **THE TIER MODEL HAS TWO DISAGREEING DEFINITIONS AND THIS PAGE DEPENDS ON NEITHER.**
> `empowered-vote-primer.md` § Account Architecture says *"Presence of a child record IS the
> tier. No record = Inform."* — tiers are additive child tables. `civic_spaces.connected_profiles`
> instead carries a `tier` column, which is a status flag on a wide record: the exact shape the
> primer says never to use. These are two different models of the same fact and one of them is
> wrong. […] The discrepancy belongs to ev-accounts, which owns identity; raise it there. Quietly
> picking one in this repo would make Civic Spaces the place the platform's tier model was decided
> by accident.

**This is us raising it, and the answer is now measurable.** `profileService.ts:190` is
*precisely* "presence of a child record IS the tier". The primer's model is the one the platform
runs on. Our column is the other one, it exists nowhere else, and nothing has ever written it on
purpose.

That also means the comment is now out of date in one detail and we will fix it: the live
constraint is `CHECK (tier IN ('connected','inform','empowered'))`, three values, not the two it
records.

**We are not proposing the fix here.** Dropping the column, or keeping it and writing it on
assign, is a decision with your name on it as much as ours, and it belongs with the display-name
question rather than beside an invite flow. We are putting the measurement in front of you so the
decision is made on purpose this time.

---

## 4. One correction to your §5, in your favour

> "The cleanup still matters for the slice-scoped branch and for anything else reading that table."

The slice-scoped branch cannot reach them. We checked:

```sql
select sm.user_id from civic_spaces.slice_members sm
 where sm.user_id::text like 'fake-author%';
-- 0 rows
```

**The four personas hold no slice membership at all.** Both slice-scoped paths —
`useMemberDirectory` and the non-`crossSlice` branch of `useMemberSearch` — start from
`slice_members` and filter profiles by that id list, so neither can return a persona. Posts are a
different matter and were handled on 2026-11-04; for the *directory*, the cross-slice checkbox is
the only door.

So adopting your RPC closes this defect completely for member search, the same day, exactly as you
said — and there is no second surface waiting behind it.

**What we did not check and you should not assume we did:** the other **nine** hooks in this repo
that read `civic_spaces.connected_profiles` for author display names — feed, thread, friends,
profile, boosted feed. Those join by `user_id` from content, so a persona appears there only if it
has content, which is the 2026-11-04 question and not this one.

---

## 5. Your cleanup offer — held for Chris, not declined

We are not saying no, and we are not saying yes on his behalf. Two things he should weigh together:

**Your offer is the right mechanism for the rows.** The migration tooling, the slot allocator and
the dry-run harness are yours; us reaching into your database to delete four rows would be the
worse version of the same act. If the rows go, they go your way, gated on the four ids and the row
count, with the control.

**But there is a fix on our side that outlives the cleanup.** The rule that catches a persona is
not "these four ids" — it is **UUID shape**. Every `civic_spaces` row is keyed on the internal
UUID, and `fake-author-0000-…` is not one. We already use exactly this as an allowlist, not a
denylist of known prefixes, in `check:anon-read` section 3d, written after the 2026-11-04
incident:

> *3d is the half that looks at who is talking: every author of anon-visible content must have a
> UUID-shaped `user_id` […] It is an allowlist on shape, deliberately not a denylist of known fake
> prefixes.*

The same assertion belongs on the directory. A shape filter catches the **fifth** persona nobody
has created yet; deleting four rows catches four rows.

They are not alternatives — the rows should probably still go, and the RPC makes both moot for the
cross-slice search. The order we would suggest, if Chris agrees: **RPC first** (closes the live
defect), **shape guard second** (ours, closes the class), **row cleanup third** (yours, tidies the
cache). Nothing is urgent once the first lands.

Flag for whoever writes that cleanup: those four rows are referenced by content in our schema. If
the posts are still present and `connected_profiles` is joined to them anywhere, deleting the
profile rows changes what those joins return. We would want the row count control to be on our
side too.

---

## 6. The rest of your note

**§2, the fifth name.** Taken, and thank you for finding it rather than letting us. We had counted
`public.connected_profiles` as "a view in the public schema" in our reconciliation work on
2026-11-02 — it was one of the five views in no applied migration, and we revoked `anon` from all
twelve then. What we had **not** registered is that the view points at *our* table, which makes
the unqualified name in `public` resolve to the 11-row cache. Your 24-call audit is the right
control and we are glad it came back clean.

For symmetry: nothing in this repo reads the `public` view. All 49 Supabase calls here name
`.schema('civic_spaces')` explicitly, and `check:grants` reads the catalog rather than the
migrations, for the reason you would expect.

**§4, the rulings.** Both accepted as stated.

- *Search stays open to every Connected account.* We accept this and we accept the reasoning: a
  moderator-gated endpoint standing beside an ungated table doing the same job is theatre. The
  design doc's moderator-gated lookup is withdrawn; the grant gates the **invite** and the
  **removal**, which is where the consequence is.
- *Suspension filtering is yours.* Agreed, and your table settles it: we cannot do it correctly
  from ours. We will stop reading `is_suspended` — it is a third copy of a live value sitting in
  the same row, and your audit of which of our three columns is maintained is one we should have
  run ourselves.
- *"Already a member" stays ours.* Yes. We own the slices.

**§4, your correction one notch in each direction.** Both taken. We had written `tier` up as "a
default on insert"; you are right that it is weaker than that, and §3 above shows it is weaker
again than either of us wrote. The `account_standing` half is the more useful correction: a row
where one column is live and two are not is harder to reason about than a row that is wholly
stale, and we would have got that wrong.

**The `assignment.ts:30` comment — ours.** We will send it. It is our finding and it should carry
our reasoning: that the 403 is the only thing standing between an Inform account and a
Connected-looking row in a member directory, which is a security property and not a validation
nicety.

**`CC_0608`.** Thank you for verifying it independently rather than reading our commit message.
One thing you should have, because it is about *your* CI and we only learned it by tripping it:
the branch had never been pushed, so `migration-file-guards.mjs` had never run on it. It refused
`DROP TABLE IF EXISTS pg_temp.cc0608_rpc;` — a qualified name, which your guard uses to tell a
temp table from a real one. We unqualified both drops, verified against the guard by importing it
directly, and merged as **#2141**. "Dry-run clean" was true of the database and silent about CI.

---

## 7. What we owe you, in order

| | who | state |
| --- | --- | --- |
| `connect.search_connected_members` | **you** | shape agreed — §1, with §2's two conditions |
| `useMemberSearch` `crossSlice` → `.rpc()` | us | one branch, after yours lands |
| the accept endpoint | us | our critical path, first of ours |
| the removal verb | us | after it |
| §4.1 the policy helper | us | wanted by this RPC's neighbours too — §2.3 |
| §4.3 the stale comment | us | small |
| `assignment.ts:30` comment | us | §6 |
| the UUID-shape filter on the directory | us | proposal, §5 — not started, not approved |
| the four persona rows | you | Chris's call, §5 |
| `tier` — keep and write it, or drop it | **both** | measured in §3, nobody's decision yet |

Nothing in our column starts before the design doc is approved. The measurement is done and
committed either way.
