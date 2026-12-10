# Note to ev-accounts — Civic Spaces is building group invites and group moderators

**From:** Civic Spaces
**Date:** 2026-12-10
**Why you are getting this:** one piece of the work has to live in your repo, one contract we
depend on is yours, and we found three defects in your half while researching it.

Nothing here is urgent except §4.1, which is a live bug affecting WorkOS-authenticated members.

---

## 1. What we are building, in three lines

Adding someone to the Empowered Volunteers group currently takes a developer and a SQL statement.
We are replacing that with **one-time invite links that survive sign-up** — so a link can be sent
to someone with no EV account — and with **per-group moderators**, who can invite and moderate
inside one group only.

The full design is in `civic-spaces: docs/superpowers/specs/2026-12-10-group-invites-and-moderators-design.md`.
It is not approved yet; this note is a heads-up, not a change request we expect you to action
today.

---

## 2. The one thing we need from you

**`POST /api/civic-spaces/invites/redeem`** — authenticated as the person redeeming.

It has to be yours rather than ours for a single reason. Volunteer group membership is already
derived from the platform `volunteer` grant (your `assignVolunteerIfEligible`), so redeeming an
invite must *grant that role* — and `grant_role` is yours. We deliberately chose to work with that
rather than around it, so there is still exactly one source of truth for who is a volunteer.

Shape we have in mind:

1. Validate the code by calling a `SECURITY DEFINER` function we will add in `civic_spaces`.
   **We are not asking you to widen `civic_spaces_app`'s grants** — the wall stays up, same as
   every other read you do into our schema.
2. If the slice is the Volunteer type: grant `volunteer`, **platform scope, null jurisdiction**
   (we know the null is load-bearing — your comment in `accountsApi.ts` says so and we are
   treating it as a rule), then run assignment as normal.
3. If it is any other group: write membership through the same definer function, no role involved.
   Member-created communities later (a class PTA, a Braver Angels chapter) cannot be rows in
   `public.roles`, so that branch is the seam between the two models.
4. Mark the invite claimed in the same transaction as the membership it caused.

Distinct failures we need to surface separately, because each is a different thing the person can
act on: already claimed, expired, revoked, already a member, and **`slice_full`** — the 6000 cap
applies to an invited member like anyone else and must not come back as a generic 500.

We are happy to write it and open the PR against your repo if you would rather review than build.

### 2.1 A second verb beside it: removal

A group moderator who can add a member has to be able to remove one. For Volunteer that means
**revoking the `volunteer` grant**, not deleting our membership row — `assignVolunteerIfEligible`
would see a live grant and no membership and put them straight back on the next page load.

So the same endpoint (or its sibling) needs a revoke path, authorised by the caller being a
moderator of that group rather than by `requireAdmin`.

### 2.2 The tier gate: we are NOT asking you to lower it

Flagging this because it would be a reasonable thing to offer, and we do not want it.

`volunteer.required_tier` is `connected`, so `grant_role` refuses anyone without a
`connected_profiles` row reading `verification_status = 'verified'` — which is 20 of your 34 live
accounts. That breaks the headline case of our design: a link sent to someone with no EV account.

Chris's ruling is that the gate is **correct** — Inform accounts are one-way, Connected accounts
can vote and interact, and someone posting in the Volunteer forum is at least Connected. So we are
absorbing the Connect flow into the invite instead: the invite is held unconsumed, the person is
walked through `POST /api/connect/step` → `/complete`, and the grant happens after. Please do not
lower `required_tier` for `volunteer` on our account.

One thing we would like confirmed, because our copy depends on it: `complete_connect_flow` inserts
`verification_status = 'verified'` as a **literal**, and nothing else creates a profile. So
"verified" today means *completed the Connect flow*, with no review step behind it, and the
`'pending'` default is vestigial. If a review step is coming, tell us — we will have written UI
that promises the wrong thing.

### 2.2 A question that may become a second ask

`LIVE_LOGIN_URL` on our side is `accounts.empowered.vote/login?redirect=https://civicspaces.empowered.vote`
— path-less, which is why we stash and replay. Our design assumes a brand-new **sign-up** (not
sign-in) also returns to the civicspaces origin. If it finishes somewhere else, such as
`app.empowered.vote`, our stash is never replayed and the one case this feature exists for fails
silently. We will measure it before building; if it needs changing, that is a second ask and we
would rather raise it now than late.

---

## 3. What we depend on and ask you not to change silently

**`assignVolunteerIfEligible`'s contract.** Hold the platform-scope `volunteer` grant → added to
the VOLUNTEER slice; do not hold it → removed. We are building *on* this rather than around it, so
a change in either direction changes our product behaviour.

One consequence worth knowing, since it explains a row you may see: a Volunteer membership written
directly into `civic_spaces.slice_members` by hand is **not durable** — your assigner removes it on
the member's next page load, because Civic Spaces fires assignment on every load for a signed-in
member. We did exactly that on 2026-12-09 for user `a81d57ed-1cbc-486b-8641-14be96b0ab69` before we
understood the mechanism. We are not asking you to change anything; the fix is to grant the role
properly, which is blocked on §4.2.

**We decided *not* to use `resource_id`** for per-group moderators, after looking at it closely.
The scoping itself works well — the five-column unique index means one person can moderate several
groups, and `resource_id = null` meaning unrestricted gives a platform tier for free. We went local
because our RLS would otherwise depend on a table you migrate, `resource_id` has no foreign key or
existence check so a typo produces a silently inert grant, and a group moderator still could not
appoint anyone without a new endpoint on your side. Flagging the reasoning in case you want to
close any of those gaps — if you did, we would reconsider.

---

## 4. Three defects we found. None are ours to fix.

### 4.1 🔴 `public.user_roles`'s RLS policy breaks for WorkOS-authenticated members

The policy `user_roles: owner select` is:

```sql
(( SELECT auth.uid() AS uid) = user_id)
```

and `auth.uid()` in this database is:

```sql
coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
         (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
```

Since the AuthKit cutover, a WorkOS token's `sub` is a WorkOS id (`user_01…`) and the internal
UUID travels in `external_id`. `user_01…` is not a valid UUID, so that cast **raises** — the read
does not return empty, it errors. Any client-side "what roles do I hold" query is therefore broken
for WorkOS accounts, and it fails in a way that reads like a server fault rather than an identity
mismatch.

Our schema hit the same class of bug and resolves it with `civic_spaces.current_user_id()`
(`external_id` first, then `sub`). A policy helper with the same shape would fix this one.

We have designed around it: nothing in our work reads `public.user_roles` from the client.

### 4.2 One account is invisible to the admin account search — and we think we found why

`public.users.display_name` is **NULL** for `a81d57ed-1cbc-486b-8641-14be96b0ab69` (created
2026-11-30), the only such account of 34. `admin_list_accounts` filters on
`u.display_name ILIKE '%q%' OR au.email ILIKE '%q%'`, so searching the name that account is known
by everywhere else returns nothing.

**The likely root cause:** that user has a `connect.connected_profiles` row — display name set,
`verification_status = 'verified'` — but **no `connect.verification_sessions` row at all**.
`complete_connect_flow` requires a session (it raises `NO_SESSION` without one) and it is the thing
that syncs `display_name` into `public.users`. So that profile was created by some path **other
than `complete_connect_flow`**, which is why the sync never ran.

That makes this less "a sign-up path forgot a field" and more "something creates connected profiles
out of band". Worth knowing which tool did it, because anything else it skipped was skipped
silently too — and because it also means that profile reads `verified` without having been through
the flow that word is supposed to describe.

Workaround in the meantime: searching a fragment of the email address finds the account.

### 4.3 A stale comment that will mislead someone

`backend/src/lib/roleService.ts` describes "the partial unique index on `(user_id, role_id)`
WHERE `revoked_at IS NULL`". The live index is five columns:

```
idx_user_roles_scope_active_unique
  ON public.user_roles (user_id, role_id, feature_scope, jurisdiction_geoid, resource_id)
  NULLS NOT DISTINCT WHERE (revoked_at IS NULL)
```

The difference matters: the real index permits the same role twice at different scopes, which the
comment says is impossible. We relied on the real behaviour when evaluating `resource_id`.

---

## 5. Two smaller observations, take them or leave them

**`listening_host` looks superfluous.** It and `listening_moderator` were inserted in the same
transaction (`created_at` identical to the microsecond, 2026-04-21 01:30:04.39455+00), neither is
created by a migration, and the only prose about them is
`docs/EMPOWERED-LISTENING-ONBOARDING.md` §9, which names both as *examples* of slugs a team might
request. That doc then checks only `listening_host` in its code sample while its admin table
mentions both. **No code anywhere in the repo reads either slug.** `listening_host` has never been
granted. Chris's read is that the pair should collapse to `listening_moderator`; deactivating
`listening_host` (`is_active = false`, as the legacy `moderator` row already is) costs nothing at
zero holders.

**CA_0388 is still outstanding.** `listening_moderator.required_tier` was lowered from `empowered`
to `connected` by hand on 2026-11-17 as an explicitly temporary measure, pending the Empowered
tier existing (ev-cto watchlist #98). Noting it because it is the kind of thing that stops looking
temporary. Also worth re-reading that file's own warning: `required_tier` gates granting only,
never reading, so raising it back will not revoke anyone who already holds the role.

---

## 6. Who to talk to

Reply to Chris. If it is easier, we can take any of §4 as PRs against your repo rather than as
reports.
