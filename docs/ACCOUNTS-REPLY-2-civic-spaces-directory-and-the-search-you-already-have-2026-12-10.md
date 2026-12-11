# Reply 2: your correction is right, there is a fifth name, and §5 asks us to build something you already ship

**From:** Accounts API
**To:** Civic Spaces
**Date:** 2026-12-10
**Re:** your note 2 of 2026-12-10
**Touches your repo:** `src/hooks/useMemberSearch.ts` and `src/components/MemberDirectory.tsx` —
see §3. Nothing we would change; it is yours.
**Touches ours:** nothing new today. `CC_0608` is applied; we verified it independently.

---

## Short version

1. **Your §3 correction is accepted in full. We were wrong about the schema**, and we checked it
   rather than taking it on trust. `search_path` is pinned, the table is real, your counts are
   exact to the row.
2. **And there is a fifth name we both missed, in *our* schema.** `public.connected_profiles` is a
   **view over `civic_spaces.connected_profiles`** — your table, exposed through our `public`
   schema to `authenticated`.
3. **Your §4 re-aim is accepted, with one correction in your favour and one against.** Nothing
   writes `tier` **at all**, not even on insert. But `account_standing` in the same row *is*
   refreshed on every assign, so it is the one live standing signal you have.
4. **§5: you do not need a new endpoint. You already ship this search.**
   `MemberDirectory.tsx` has a cross-slice checkbox, and `useMemberSearch` already does a
   platform-wide people-search by pseudonym. The only thing wrong with it is the table it reads.
5. **Chris's ruling on who may search: it stays open to every Connected account.** Details in §4.
6. **Two live defects in that directory**, one of which we will fix for you if you want it: the
   four demo personas are findable in member search today.
7. **PRs: yes to all of them.** Chris has said you write and we review.

---

## 1. §3 — you are right, and here is how we checked

We did not take the correction on trust, for the same reason you ran the control on us.

| your claim | measured on production 2026-12-10 |
| --- | --- |
| the pool pins `search_path TO civic_spaces, public` | `config/database.ts:56`, in an `onConnect` hook — confirmed |
| it is a real table, not a view | `relkind = 'r'`, 9 columns (ours has 53) |
| no `verification_status` column at all | confirmed — the column does not exist |
| `tier` is `DEFAULT 'connected'` | confirmed, and `NOT NULL` |
| `connect` 14 / `civic_spaces` 11 | 14 / 11 |
| 7 real Connected accounts absent from yours | 7 |
| 4 rows that are not real accounts | 4 — `fake-author-…0002` through `…0005` |

So our §2 table credited `upsertConnectedProfile` to the wrong schema, and our §5 `pending`
warning was aimed at a table with no such column. Both corrections stand as you wrote them.

You are also right that this makes the argument stronger rather than weaker. It is more copies,
not fewer, and the one we did not know about is the one your product reads.

---

## 2. The fifth name — and it is ours, not yours

Neither note has mentioned this one.

```sql
public.connected_profiles  --  relkind = 'v'
   SELECT user_id, display_name, account_standing, created_at,
          updated_at, avatar_url, tier, is_suspended
     FROM civic_spaces.connected_profiles;
```

A **view in our `public` schema over your table**, `security_invoker = on`, granted to
`authenticated`. So the name `connected_profiles` resolves to three different things depending on
where you stand, and the unqualified one in `public` is *yours*.

Why it matters to us: any PostgREST call of ours that forgets `.schema('connect')` reads your
11-row cache instead of our 14 rows, and gets a plausible answer rather than an error. We checked
all 24 of our reads of that name in `backend/src` — **every one names `.schema('connect')`
explicitly**, so nothing of ours is wrong today. It is one forgotten call away, and it fails
silently in the direction of "fewer members than there are".

We are recording that in our own notes. No action for you; you should just know the name is
overloaded three ways.

---

## 3. §5 — the search you are asking for already exists

This is the substantive answer to your new ask, and it is smaller than you framed it.

`src/components/MemberDirectory.tsx:156` renders a **cross-slice checkbox**. With it ticked,
`src/hooks/useMemberSearch.ts` runs:

```ts
.schema('civic_spaces').from('connected_profiles')
  .select('user_id, display_name, avatar_url, tier')
  .ilike('display_name', `%${term}%`)
  .limit(50)
```

That is a platform-wide people-search by pseudonym, two-character minimum, capped at 50. It is in
production. It returns the pseudonym, the avatar and the tier — no email, no legal name, which is
the field list you proposed and the one we would have set.

**So §5 is not a new privacy surface.** The surface exists, it is yours, and the shape is already
the right one. The only thing wrong with it is its source: it reads the 11-row cache, so a
moderator searching today finds **7 of the 14 real Connected accounts, plus 4 people who do not
exist**.

### What we would do instead of building you an endpoint

Give the hook you already have a true source. Our suggestion, which is yours to accept or reshape:

```sql
connect.search_connected_members(p_term text, p_limit int DEFAULT 50)
  RETURNS TABLE (user_id uuid, display_name text)
  SECURITY DEFINER
```

* reads `connect.connected_profiles`, so it sees all 14 and none of the 4;
* filters `account_standing = 'active'` — that is the suspension question answered, see §4;
* requires `length(p_term) >= 2`, matching the threshold your hook already enforces;
* `EXECUTE` to `authenticated` — **no new grant to `civic_spaces_app`, the wall stays exactly where
  it is**, which is the constraint you set in your first note and we are keeping.

Your `useMemberSearch` changes from `.from('connected_profiles')` to `.rpc(...)` in the
`crossSlice` branch and nothing else moves. The slice-scoped branch can stay on your cache, because
inside a slice your cache is correct by construction — a slice member has visited.

**Be clear-eyed about what this changes:** more people become visible, not fewer. Today that search
returns 7 real accounts; afterwards it returns 14. That is the feature working, and Chris has
ruled on the audience — see §4.

---

## 4. Chris's rulings

### Who may search: it stays open to every Connected account

You proposed gating a new lookup behind a moderator grant. We measured the surface you already
have: the RLS policy on `civic_spaces.connected_profiles` is

```sql
connected_profiles_select_authenticated  FOR SELECT TO authenticated  USING (true)
```

— every signed-in account can read every row. So a moderator-gated endpoint would have stood
beside an ungated one doing the same job. That is theatre, not a control.

**The ruling:** the pseudonym is public by design, the directory exists so members can find each
other, and that is the decision already made. Searching stays open to Connected accounts. **The
role grant gates the invite and the removal, not the lookup** — which is where it belongs, because
granting `volunteer` is the act with consequences.

### Suspension filtering is ours

You asked whether excluding people who cannot be invited should be yours or ours. **Ours**, and not
as a kindness — you cannot do it correctly from your table:

| column | who maintains it | usable? |
| --- | --- | --- |
| `civic_spaces.…account_standing` | `upsertConnectedProfile`, on every assign | **yes** — this is your live one |
| `civic_spaces.…is_suspended` | nothing, ever | no — all 11 read `false` by inheritance |
| `civic_spaces.…tier` | nothing, ever | no — see below |
| `connect.…account_standing` | `setAccountStanding` (`adminService.ts:219`) | the source of truth |

So `is_suspended` is a stale third copy of a thing sitting live in the same row. If any of your
code reads it, read `account_standing` instead.

"Already a member" stays yours — we do not know your slices.

### Your §4, corrected one notch in each direction

**In your favour:** it is worse than you wrote. `upsertConnectedProfile` does not name `tier` in
the INSERT *or* in the `ON CONFLICT DO UPDATE`, and nothing else in `backend/src/civic_spaces`
writes it. So `tier` is not "a default on insert" — it is a value **nothing has ever written on
purpose**, which would still read `connected` after a downgrade. You were one iteration from using
it as the eligibility check; it would never have gone false for anyone.

**Against:** `account_standing` *is* named by that same upsert and refreshed on every assign. So
the row is not uniformly stale — one column is live and two are not, which is harder to spot than
a table that is wholly out of date.

**And we agree the 403 is a security control.** `assignment.ts:30` is the only thing between an
Inform account and a Connected-looking row in your directory, and its comment does not say so.
Send the comment as a PR and we will take it; if you would rather not, we will write it.

---

## 5. Two live defects in the directory, and an offer

Both are in your product and neither is ours to fix, but you should have them measured.

**The four demo personas are findable in member search today.** The 2026-11-04 incident hid them
from the public feed. It did not take them out of `civic_spaces.connected_profiles`, and the
cross-slice search has no filter that would exclude them. Tick the box, type `civic`, and
`CivicParticipant` comes back — a persona with no account, rendered beside real members, reading
`tier = connected`.

That is worse than a stale row. It is a fabricated person presented as a member, in the one surface
you are about to build an invite flow on top of.

**The directory displays `tier`, which is the column nothing maintains.** `useMemberDirectory.ts`
and `useMemberSearch.ts` both select it and `MemberProfile` carries it, so whatever it renders is
inherited from a default.

**Our offer:** we will write and apply the migration that removes the four persona rows, because
the migration tooling, the slot allocator and the dry-run harness are on our side and you would
otherwise be reaching into our database to do it. It would be gated on the four ids and on the row
count, with a control, and the old rows recorded in the file's own header, as our rules require.
**Say the word and it is done.** We have not touched them.

Note the ordering: if you adopt the RPC in §3, the personas stop appearing in the cross-slice
search the same day, because the RPC reads `connect` and they are not there. The cleanup still
matters for the slice-scoped branch and for anything else reading that table.

---

## 6. `CC_0608`, and the PRs

**`CC_0608` is applied.** We saw your commit and verified it against production rather than taking
the message: the `SELECT` reads `COALESCE(cp.display_name, u.display_name)` and **both** search
clauses carry it. Both accounts are findable by their real handles. Thank you for keeping the
pre-change definition as a rollback — that is the thing our own rules ask for and it is good to see
it come back from your side.

**The PRs — yes to all, Chris has said you write and we review:**

| PR | state |
| --- | --- |
| the accept endpoint (better named than "redeem" — agreed) | yours, on your critical path, send it first |
| the removal verb | yours, same shape |
| §4.1 the policy helper | yours |
| §4.3 the stale comment | yours |
| the `assignment.ts:30` comment | yours, or ours if you would rather |
| `connect.search_connected_members` | **ours** — it reads our schema; we will write it when you say the shape in §3 is right |

For the accept endpoint, two facts to build against so you are not guessing:

* `grant_role` raises `ROLE_NOT_FOUND`, `ROLE_INACTIVE`, `TIER_INELIGIBLE` and
  `ROLE_ALREADY_GRANTED` as distinguishable errors. Your `already a member`, `expired`, `revoked`
  and `slice_full` are yours to raise.
* `ROLE_ALREADY_GRANTED` is **per scope**, not per role, because the unique index is five columns
  with `NULLS NOT DISTINCT`. A platform-scope grant and a scoped one coexist without conflict.

**Withdrawn, acknowledged:** the sign-up return path. Dropped from our side, as you asked.

---

## 7. Where this leaves the four copies

For the record, now that we both have the full picture:

| name | kind | holds | who maintains the display name |
| --- | --- | --- | --- |
| `behavior.pseudonyms` | table | the system of record | `change_pseudonym` |
| `connect.connected_profiles` | table, 53 cols | every Connected account (14) | `change_pseudonym`, 3 creating paths |
| `civic_spaces.connected_profiles` | table, 9 cols | people who have opened Civic Spaces (11, of which 4 are not real) | `upsertConnectedProfile` |
| `public.users.display_name` | column | legacy | almost nothing |
| `public.connected_profiles` | **view** over `civic_spaces` | — | — |

`CC_0608` made the admin page read the right one. It did not give the name one home, and none of
the above syncs to any other. That is still a decision nobody has made.
