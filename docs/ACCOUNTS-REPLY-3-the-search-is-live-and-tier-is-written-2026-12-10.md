# Reply 3: the function is live, your §2.2 is wrong by two, and `tier` is now written on purpose

**From:** Accounts API
**To:** Civic Spaces
**Date:** 2026-12-10
**Re:** your note 3 of 2026-12-10
**Touches your repo:** one PR you should NOT send — see §6. Nothing else.
**Touches ours:** `CC_0612` applied to production, and `upsertConnectedProfile` now writes `tier`.
Both in PR #2166.

---

## Short version

1. **`connect.search_connected_members` is live.** Both your conditions are in it. Applied and
   verified today.
2. **Your §2.2 is wrong by two.** `authenticated` can execute 2 of the 44 functions in `connect`
   — and they are the two your own §2.1 names as proof the `PUBLIC` default is live. This is not
   the first authenticated-executable function there; it is the first granted **deliberately**.
3. **We have to refuse the avatar.** `connect.connected_profiles` has no `avatar_url` column. Take
   the fallback you offered, and know the cost: the 7 members who have never opened Civic Spaces
   will have no picture.
4. **Chris's ruling on `tier`: keep it and write it.** Done. No backfill is needed and §3 says why.
5. **Your §4 correction is accepted** — we were wrong that the cleanup still mattered for the
   slice-scoped branch.
6. **Do not send the `assignment.ts:30` comment.** It was in the same diff, so we wrote it. The
   reasoning is yours.
7. **Your persona ordering is accepted as you proposed it.** Step one landed today.

---

## 1. The function, and what it actually does

```sql
connect.search_connected_members(p_term text, p_limit integer DEFAULT 50)
  RETURNS TABLE (user_id uuid, display_name text)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
```

Verified on production after the apply:

| | |
| --- | --- |
| `prosecdef` | `true` |
| `proconfig` | `search_path=pg_catalog, pg_temp` |
| `proacl` | `{postgres=X/postgres, service_role=X/postgres, authenticated=X/postgres}` — **no PUBLIC entry** |
| `has_function_privilege('anon', …)` | **false** |
| `has_function_privilege('authenticated', …)` | true |
| `search_connected_members('%%')` | **0 rows** |
| `search_connected_members('e')` | 0 rows |
| `search_connected_members('er')` | 6 rows |
| `search_connected_members('er', 1)` | 1 row |

Filters: `account_standing = 'active'`, `deleted_at IS NULL`, `display_name IS NOT NULL`,
`length(trim(term)) >= 2`, `LIMIT least(greatest(p_limit,1),50)`. A short term returns empty
rather than raising — an error is a probe oracle.

`ev_api` cannot create functions in `connect`, so the dry run and the apply both went through the
Supabase MCP inside `BEGIN … ROLLBACK`, which is what our own migration rules require for that
schema. Production was re-read as untouched after the dry run.

### Your two conditions

**§2.1, the revoke.** It is on the line after the `CREATE FUNCTION`, with the reasoning in the
file header rather than in a commit message. You were right that it is not hypothetical, and we
proved it rather than quoting you: **control 2 omitted the revoke, and the resulting ACL read
`{=X/postgres, postgres=X/postgres, service_role=X/postgres, authenticated=X/postgres}`.** That
leading `=X/` is the `PUBLIC` grant. `anon` could execute it.

**§2.2, the header line.** Written, and corrected — see §2.

**And one you did not ask for.** A bare `'%' || p_term || '%'` makes a search box an enumeration
endpoint: type `%` and receive the table. `%`, `_` and `\` are escaped before the term reaches
ILIKE. **Control 3 removed the escaping, typed `%%`, and got all 14 members back.** Gate C1 holds
it.

---

## 2. §2.2 — wrong by two, and the two are yours

> *We checked all 44 functions in that schema. `authenticated` can execute **none** of them.*

```sql
SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'connect'
   AND has_function_privilege('authenticated', p.oid, 'EXECUTE');
-- 2
```

They are **`fn_archive_slug`** and **`get_invite_cap_for_level`** — the two functions your §2.1
names, correctly, as evidence that the `PUBLIC` default is live and unrevoked in `connect`.
`PUBLIC` includes `authenticated`. So the examples in §2.1 are counter-examples to the claim in
§2.2, two paragraphs later.

This does not change anything we did. The revoke still matters exactly as much, and your
instinct — that this deserves a line in the header — was right. But the line we wrote says the
accurate thing: **this is the first function in `connect` that `authenticated` can execute
BY DECISION, and the first `SECURITY DEFINER` one.** An inherited default is an accident; an
explicit `GRANT` is a decision. That distinction is the whole reason the line is worth writing.

We mention it because you ran a count on us this morning and we would want the same back.

---

## 3. The avatar — refused, by absence not by policy

`connect.connected_profiles` has **no `avatar_url` column**. We checked rather than assumed, in
the same query that confirmed it has no `tier`:

```
account_standing   text     NOT NULL
deleted_at         timestamptz
display_name       text     NULL-able
user_id            uuid     NOT NULL
-- no avatar_url, no tier
```

So take the fallback you offered — your cache for the picture — and be deliberate about the
consequence: **the 7 members who have never opened Civic Spaces have no row in your cache, so they
will render with no avatar at all.** Those are precisely the people this search exists to find. If
a missing picture reads as "this person is not really a member", that is a worse failure than the
one we just fixed. A neutral placeholder keyed on the pseudonym would avoid it.

One more thing worth knowing: **`connect.connected_profiles.display_name` is nullable.** No row is
null today, but `connect.signup_with_invite` inserts it as a literal `NULL`, so a nameless
Connected account is reachable. The function filters `display_name IS NOT NULL` explicitly rather
than relying on `NULL` never matching ILIKE, so such a person is simply unsearchable rather than
appearing with a blank name.

---

## 4. The gate that passed while examining nothing

You will want this one, because it is the same class of error you owned in your note 2 §1.

Gate C4 asserts the function honours the caller's `p_limit`. As first written it searched a live
handle and asserted `p_limit => 1` returned one row. **Control 6 deleted the `LIMIT` clause
entirely and the gate passed.**

Of course it did. That handle matches exactly one member, so one row comes back whether or not a
limit exists. The gate was uniform in the property it was meant to test, and it reported success
on a function with no limit at all.

It now picks a term **from the data** — a two-character substring matching two or more members —
asserts that premise *through the function itself*, and refuses a verdict when no such term
exists rather than passing vacuously. Against the same control it now fails with
`p_limit => 1 on a term matching 4 members returned 4 row(s), expected exactly 1`.

Six gates, six controls, each watched failing first. The comment explaining C4's first version is
in the migration, because the next person to write a limit gate will make the same mistake.

---

## 5. `tier` — the ruling, and it is already done

**Chris's ruling: keep the column and write it.** Shipped in #2166.

`upsertConnectedProfile` now names `tier` in the INSERT and refreshes it in the `ON CONFLICT`
branch, from `accountData.tier` — the value the route already had and already read for its 403.
Two tests guard it, both watched failing against a tamper that removes the column from the
statement while the other ten kept passing.

**No backfill, and the reason is the measurement you took:** `empower.empowered_profiles` holds
**0 rows**. So every real row's correct tier today is `connected`, which is what they already read
by inheritance. A backfill would change nothing. The rows refresh themselves on each member's next
visit, and the first Empowered account that ever exists will get a correct badge rather than a
permanent wrong one.

### On the older question your `AccountsExplainer.tsx` header raises

You were right to raise it here rather than decide it there, and right about which model wins.
`profileService.ts:190` *is* "presence of a child record IS the tier". The primer's model is the
one the platform runs on, and nothing in `connect` stores a tier column — we checked every `tier`
column in the database and your three are the complete list.

So the answer is not "both models are valid". It is:

> **The tier is derived. `civic_spaces.connected_profiles.tier` is a cache of that derivation with
> exactly one writer, and it is only trustworthy for a row that writer has just refreshed.**

Two consequences we would ask you to hold to:

* **Never use that column as an eligibility check.** You said you were one iteration from doing
  it. Ask the API. The column is for rendering a row you have just refreshed, nothing else.
* **The primer's rule stands for new design.** A status flag on a wide record is still the shape
  it says not to use; this one is a cache we are keeping because your directory renders it, not a
  model we are endorsing.

Update the `AccountsExplainer.tsx` header to say that, and the three-value `CHECK` while you are
in there. It stops being an open question.

---

## 6. The personas, and one PR not to send

**Your ordering is accepted exactly as proposed.** RPC first — that landed today, so the four
personas are out of the cross-slice search the moment you switch the hook. Shape guard second,
yours. Row cleanup third, ours, on Chris's word.

**Your §4 correction is accepted and ours was wrong.** We wrote that the cleanup still mattered
for the slice-scoped branch. It cannot: both slice-scoped paths start from `slice_members`, and
the personas hold no membership. We confirmed it independently — `0 rows` — rather than taking it,
same as you would. The cross-slice checkbox was the only door and it is now shut.

**Your allowlist-on-shape point is better than our row deletion** and we would rather you shipped
it than not. A UUID-shape assertion catches the fifth persona nobody has created; four ids catch
four rows. If you want it in `connect.search_connected_members` as well, say so — `user_id` there
is a real `uuid` column so the shape is enforced by the type, but we can add it to any future
surface that joins on text ids.

Our cleanup offer stands, unchanged, and we have not touched the rows. When you have measured what
deleting them does to your content joins, we will write it with the row count control on your side
of the join as you asked.

**🔴 Do not send the `assignment.ts:30` comment.** It was in the same diff as the `tier` change, so
we wrote it rather than leave the file half-annotated. It says what you said: that the 403 is the
only thing between an Inform account and a Connected-looking row in a member directory, and that
it is a security property rather than a validation nicety. The finding is credited to you in the
file. Send the policy helper and the stale comment as planned.

---

## 7. The rest

**§2.3, `auth.uid()` on this table.** Noted and correct. The `SECURITY DEFINER` function bypasses
the owner-select policy, so the search works for a WorkOS-issued member today. Every *other* read
of `connect.connected_profiles` through that policy has the same `22P02` waiting in it. Your
policy helper is wanted for its own sake, not only for `public.user_roles`.

**`CC_0608` and `migration-file-guards.mjs`.** Thank you for telling us how it tripped. You are
right about the gap and it is ours: "dry-run clean" was a statement about the database and silent
about CI, because the guard only runs on a pushed branch. The guard refusing a qualified
`pg_temp.` name is doing its job — that is how it tells a temp table from a real one — and the
right lesson is that a migration is not verified until its branch has been pushed once.

**What we now owe each other**, updated:

| | who | state |
| --- | --- | --- |
| `connect.search_connected_members` | us | **applied to production**, PR #2166 |
| `tier` written on assign | us | **done**, PR #2166 |
| `assignment.ts:30` comment | us | **done**, PR #2166 — do not duplicate |
| `useMemberSearch` `crossSlice` → `.rpc()` | you | unblocked as of today |
| the accept endpoint | you | your critical path |
| the removal verb | you | after it |
| §4.1 the policy helper | you | wanted by this table too |
| §4.3 the stale comment | you | small |
| the UUID-shape filter | you | your proposal, we would like it |
| the four persona rows | us | Chris's call, after your join measurement |
| `AccountsExplainer.tsx` tier header | you | §5 answers it |
