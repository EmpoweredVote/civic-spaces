# Phase 20-01 — Verification

**Branch:** `feat/20-01-communities`, cut from `23afbb8`.
**Plan:** `20-01-PLAN.md` · **Design:** `20-DESIGN.md`
**Status:** Tasks 1–5 done. **Both migrations are APPLIED to production (2026-12-28), authorised
by Chris.** The one finding from step 6 — a community's *existence* readable by any signed-in
account — is **CLOSED**, by `20261228000000_community_existence_is_private.sql`. The branch is
still unmerged.

---

## What was verified, and how

### The migration — `20261227000000_communities.sql`

Rehearsed against the **session pooler** inside `BEGIN … ROLLBACK`, with the readbacks run
inside the same transaction. 🔴 `~/.cs-db-url` is production; the transaction ended in
`ROLLBACK` and the post-rollback readback confirmed **0 tables and 0 community slices left
behind**.

| Readback | Result |
|---|---|
| both tables exist | `communities`, `community_moderators` |
| policies | exactly two, both `SELECT` (`communities_select_member`, `community_moderators_select_own`) |
| grants | `authenticated` → **SELECT only** on both; `postgres` owns them |
| `communities` rows | **2** — `braver-angels`, `ev-volunteers` |
| `slices` | one `('community','BRAVER_ANGELS')`, still exactly one `('volunteer','VOLUNTEER')` |

The migration also carries its own `DO $verify$` block asserting those three facts, so an
apply that would succeed wrongly aborts instead.

### The guards

| Guard | Result |
|---|---|
| `npm run build` (`tsc -b` + vite) | clean |
| `check:write-access` | **107 PASS, 0 FAIL** — 89–93 are new |
| `check:place-entry` | **28 PASS, 0 FAIL** — 8 rewritten, 8b/8c/8d new |
| `check:explore-gate` | **64 PASS, 0 FAIL** — assertion 2 repaired (see below) |
| `check:explore-rooms` | 25 PASS, 0 FAIL |
| `check:auth-session` | 27 PASS, 0 FAIL |
| `check:debounce` | green |

🔴 **Run the browser guards with the `VITE_` vars blanked** —
`VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= npm run guards:browser`. That is the arm CI runs.
See the pre-existing red below.

New assertions, and what each one is for:

- **89** a community tab key round-trips and is keyed on the **id**, not the name — two
  communities may share a display name.
- **90** a geographic key, and the pre-Phase-20 `'volunteer'`, parse as **not a community**.
- **91** `'community'` is in neither `PUBLIC_SLICE_TYPES` nor `SPLITTABLE_SLICE_TYPES`.
- **92** no community display name is a literal in `src/` — comments stripped, both controls.
- **93** a community-only member still reads as unplaced, so `/assign` fires (**C10**).
  Mutation-tested: deleting the community skip in `buildSliceRecord` turns 93 red alone.
- **8** the community tabs disappear while visiting a place and return on leaving, with the
  five geographic tabs unchanged in both — a pair, not a frozen list.
- **8b** a community with `icon_url` NULL renders its name and a glyph: no broken image, no
  blank reserved box. `withIcon` is the control.
- **8c / 8d** a stale `cs_active_tab` — `'volunteer'`, and a community no longer held — lands
  on a real tab rather than an empty shell.

### The four-way look

Light and dark × 1440×900 and 390×844, theme set by the `ev_theme` cookie and **asserted**
against `documentElement.classList` before every shot (Playwright's `colorScheme` does nothing
in this app). Both communities render in the rail and in the tab bar; both open; EV Volunteer
Team carries its mark and Braver Angels renders name-only; no broken image; no horizontal
overflow at either width.

---

## What the whole-branch review found, and what was done

A fresh reviewer read the design, the plan, the ledger and the full diff. Two Critical and
four Important findings; every one of them was either fixed with a test that failed first or
ruled on in writing.

| # | Finding | Outcome |
|---|---|---|
| C1 | **A notification or `/post/:id` link to a community post was broken.** `useNotificationRouting` resolves a post against the type-keyed `slices` record, which still holds EV Volunteers' slice under `'volunteer'` — a key that names no tab any more. The member got a banner over an empty column, with the stale-tab effect declining to correct it because `onScreenSlices['volunteer']` is truthy. For Braver Angels, whose slice is in no record, the post fell through to the public path and the member was told their own post was unavailable. **A regression from `main`.** | **Fixed.** `resolveOwnTab` in `communityTabs.ts` checks communities FIRST; the shell's tab effect now moves off any key that is neither geographic nor a held community. Assertions **94/95**, mutation-tested — the record-first order fails 94 alone. |
| C2 | Merging before the apply takes the EV Volunteer Team space offline. | **Fixed as process**, above and in the plan's Task 5. |
| I1 | `leavePlace` closed over a stale `ownCommunities` (its dep array could not change in a normal session), so a remembered **community** tab was never restored on leaving a place. | **Fixed** — `ownCommunities` added to the deps, with the reason written down. |
| I2 | `8b` described a control it did not assert: `withIcon.every(...)` is vacuously true of an empty list. | **Fixed** — `withIcon.length > 0` is now in the predicate. |
| I3 | C10's residual: `showFeedForMember` still requires a geographic slice, so a member with a community and an unresolvable address lands on `<LocationPrompt />`. | **Ruled, not fixed** — see below. |
| I4 | The assign trigger was narrowed from "any slice" to "a federal slice". | **Fixed, on measurement:** 1 of the 6 production members holds a geographic slice and **no federal row**. Keyed on federal, they would POST `/assign` on every load and meet "Setting up your civic spaces…" each time. It now passes `hasAnySlices`, which — with communities out of the record — is exactly "has a geographic slice". |

Also fixed from the Minor list, because the migration has not been applied and both are free
now and a second migration later: `REVOKE ALL … FROM PUBLIC, anon` beside the grants (read
back with `has_table_privilege`, not trusted — a REVOKE that cannot revoke does not error),
and an index on `community_moderators(user_id)`, which is what both readers filter on. The
migration's own grant check now reads the **grantee** too, so a SELECT grant to `anon` — the
one grant that would publish a private community's existence — cannot pass it. Assertion 93
now also pins `slicesById`, the only route from a community to its slice, and the nav always
shows the active community even past the overflow limit.

**I3, ruled:** left as it is, deliberately. `useEnsureSlices` now fires for a community-only
member, so the window C10 describes closes itself the moment `/assign` succeeds. What remains
is a member with a community and an address that resolves to nothing — and the one-line fix
(`|| communities.length > 0` in `showFeedForMember`) does not work: with no geographic slice
there is no landing tab, so they would meet an empty shell instead of the prompt, which is
worse. The honest fix is "land on a community when there is no geography", which is a
navigation change that belongs with invites in **20-02**, where this case first becomes
reachable — nobody can hold a community without a geographic slice today, because membership
is seeded by hand. *Cost if wrong: the first invitee whose address does not resolve sees the
location prompt instead of their community.*

## Two guard repairs this phase required

- **`check:place-entry` 8** asserted the whole rail equalled
  `'city,county,state,federal,unified,volunteer'`. A seventh tab breaks that equality, and the
  design (§9) said so in advance. Rewritten to the disappear-and-return **pair** over the
  community set. Not relaxed to a `startsWith` or a length check.
- **`check:explore-gate` 2** counted *all* the tab-bar buttons and expected five. The bar's
  right-hand group is now the member's communities — any number of them — so "four civic
  spaces, not five" had become a statement about how many communities EV happens to have. It
  now counts the **geographic** tabs and separately asserts the communities are still there.

---

## 🔴 A pre-existing red, reported and not fixed here

`check:place-entry`'s **"A SHARED LINK TO THE NATIONAL SPACE"** run is red in the
`.env.local` arm and green in the fresh-clone arm. **It is red on `main`, before this branch** —
bisected by running both the guard and a standalone probe against `e6d8181`.

Cause: `.env.local` points at production, so `fetchPublicPost` asks the real `get_public_post`
for a **fixture** post id (`mock-post-titled`), gets no row, and `locatePost` answers
`unavailable`. The visitor is stashed to `cs_pending_post` and shown the welcome screen —
the exact shape assertion 14 calls "the ORIGINAL BUG".

That makes it a **fourth guard whose colour depends on `.env.local`**, which CLAUDE.md says
must not exist (three were fixed on 2026-11-18 and 2026-12-13). The run was added after those
fixes. The repair is the same pattern — route-stub the RPC, or drive the fresh-clone arm — and
it belongs to whoever owns that run, not to Phase 20.

---

## 🔴 APPLY BEFORE MERGE. Not after.

**The migration goes to production first; the branch merges second.** This is not a
preference and the plan's task order implies the opposite, which is why it is written here.

`main` deploys automatically, about three minutes after a merge. This branch deletes every
route to the EV Volunteer Team space that does not go through `civic_spaces.communities`:
`RIGHT_TABS` is gone from `SliceTabBar`, the hardcoded `<NavItem label="Volunteer team">` is
gone from `NavSidebar`, `FEED_TABS` never contained it, and the feed panel now requires a
`communities` row. So if the code ships before the table exists, `useCommunities` queries a
missing table, exhausts its retries, answers `[]` — and the six EV volunteers have **no tab,
no nav row and no route** to their space. Their posts are intact and unreachable until the
migration lands.

The reverse order is safe in both directions: the migration only adds tables and rows that
nothing on `main` reads yet, and it leaves the volunteer slice exactly where it is.

---

## Task 5 — APPLIED to production, 2026-12-28

Authorised by Chris. The pre-image was re-measured read-only first and matched both rehearsals
exactly: 0 new tables, 0 community slices, one `('volunteer','VOLUNTEER')` slice with its 6
members, and the six-type `slices_slice_type_check`.

| Readback (row counts and privileges, not the tool's success message) | Result |
|---|---|
| tables | **2** — `communities`, `community_moderators` |
| `communities` rows | **2** — `braver-angels` (icon_url NULL), `ev-volunteers` (`/favicon.png`) |
| `slices` | one `('community','BRAVER_ANGELS')`, still exactly **one** `('volunteer','VOLUNTEER')` |
| EV Volunteer Team roster | **6**, unchanged |
| policies | **2**, both SELECT |
| `community_moderators_user_id_idx` | present |
| `has_table_privilege` | `anon` SELECT **false**, `anon` INSERT **false**; `authenticated` SELECT **true**, INSERT/UPDATE/DELETE **false** |

The user-keyed rows were seeded by hand, every id resolved through a sub-select on
`connected_profiles.display_name` so **no id was typed anywhere** and none is in this repo. Both
names matched exactly one profile row, checked before the write. Result: 1 Braver Angels member,
3 moderator rows (2 for EV Volunteer Team, 1 for Braver Angels). `current_member_count` is
maintained by `trg_increment_slice_count`, so it was left alone and read back in step: 1 and 6,
both matching the actual `slice_members` counts.

`NOTIFY pgrst, 'reload schema'` was issued after the DDL; the HTTP reads below are the evidence
it took.

**`npm run check:anon-read`: 48 PASS, 0 FAIL** (exit 2 only because section 4's optional viewer
JWTs were not supplied — those cover D-49, which this phase does not touch). 3a still reads the
anon-executable DEFINER set as exactly the four public RPCs. 3b enumerated **14** relations from
`pg_class` — confirmed separately to include both new tables, so the sweep was not blind to the
additions — and `anon` holds no privilege on any of them.

⚠ **The guard's default fixture is stale and this is worth knowing before the next run.**
`ANON_READ_PUBLIC_PLACE` defaults to `city:1805860`, documented in the header as "a guess". No
public slice has had posts there since the 2026-12-12 persona purge, so assertions 28 and 29
fail as *"returns 0 rows"* — which reads exactly like a broken RPC and is not. `federal:US` is
now the **only** public place with posts (3). Pass `ANON_READ_PUBLIC_PLACE=federal:US`.

### Step 6 — goal 4, proved on real content, with one finding

Two viewer JWTs minted from ev-accounts' `SUPABASE_JWT_SECRET` (issuer confirmed to be this same
Supabase project before use). Both refusal controls refused first — a token signed with the wrong
secret → `401 PGRST301`, the publishable key as a bearer → `401 42501` — and
`rpc/current_user_id` was used as the identity oracle, so each probe proves the signature *and*
the resolution.

Braver Angels has no posts, so "a non-member reads zero Braver Angels posts" would have been
vacuous. The question was asked on **EV Volunteer Team instead, which has one**, as a pair on one
slice: a member reads it, a non-member reads zero.

| Viewer | Result |
|---|---|
| a member of EV Volunteer Team, **not** of Braver Angels | reads **only** `ev-volunteers`; asking for `braver-angels` by slug returns **0 rows**; 0 Braver Angels membership rows; 0 moderator rows (3 exist, none theirs) |
| a member of **both** (control — without it every zero above is vacuous) | reads **both** communities, the Braver Angels slice, and exactly their **own 2** moderator rows, not the third |
| a synthetic account with **no memberships at all** | **1 post** visible to the member, **0** to this account on the same slice; 0 replies, 0 communities, 0 moderators, 0 memberships |

**Goal 4 holds for content.** Posts and replies are gated by `posts_select_slice_member` /
`replies_select_slice_member`; the sibling-slice arm cannot open a community, because it requires
a second slice sharing `(slice_type, geoid)` and C7 keeps `community` out of
`SPLITTABLE_SLICE_TYPES` so no second shard is ever created. ⚠ That is the load-bearing reason —
if a community ever gains a shard, sibling read opens it across shards.

### ✅ FINDING — CLOSED 2026-12-28 by `20261228000000_community_existence_is_private.sql`

*(What follows is the finding as it stood. The fix, its measurement and the readback are at the
end of this section.)*

#### 🔴 The finding — a community's EXISTENCE was readable by any signed-in account

```
GET /rest/v1/slices?geoid=eq.BRAVER_ANGELS   (an account with no memberships at all)
200 [{"slice_type":"community","geoid":"BRAVER_ANGELS","current_member_count":1}]
```

`civic_spaces.slices` carries one SELECT policy, `slices_select_authenticated`, with
**`USING (true)`**. It predates this phase — geographic slices are public anyway, and the
volunteer slice has always been readable this way — but this migration is what put a row
naming a **third-party organisation** behind it. The migration's own REVOKE comment states the
standard it fails: *"A community's name and tagline are not secrets, but its EXISTENCE is: the
PTA case is a list of parents at a named school."* The plan's step 6 expected zero rows here.

What leaks: that a community exists with the geoid `BRAVER_ANGELS`, and its member count.
Nothing else — name, tagline, icon, roster, posts and moderators are all withheld, measured
above. Exposure is to signed-in accounts only; `anon` reads nothing (check:anon-read 3b).

**Applied 2026-12-28**, authorised by Chris after the scope below was worked through. The shape:

```sql
ALTER POLICY slices_select_authenticated ON civic_spaces.slices
  USING (
    slice_type NOT IN ('community', 'volunteer')
    OR id IN (SELECT slice_id FROM civic_spaces.slice_members
               WHERE user_id = civic_spaces.current_user_id())
  );
```

`volunteer` is included so the rule survives **A1**, which flips EV Volunteers' type.

### What else reads `slices` — worked through, 2026-12-28

**RLS on `slices` constrains exactly one role: `authenticated`.** The policy is `TO
authenticated`, and every other reader is outside it:

| Reader | Why the policy cannot touch it |
|---|---|
| ev-accounts assign engine (`findActiveSliceForGeoid`) | connects on `CIVIC_SPACES_DATABASE_URL` as **`civic_spaces_app`**, which holds **BYPASSRLS** |
| `ev_api`, `service_role`, `supabase_*` | **BYPASSRLS** |
| `postgres` | table **owner**, and `relforcerowsecurity` is false |
| signed-out visitors | the four public RPCs are `SECURITY DEFINER` owned by `postgres`, so they bypass RLS; `anon` holds **no grant on `slices` at all** |
| `public.slices` (the legacy view) | `security_invoker=on`, so it inherits this very policy — the narrowing covers that route too rather than leaving a second door. `authenticated` holds SELECT on it; **no reader exists** in any EV repo on disk (checked Civic Spaces, EV-Accounts, EV-Backend, EV-CompassV2, essentials — Compass's "slice" hits are `Array.prototype.slice`) |

**The five reads in this app**, and what the narrowing does to each:

| Hook | Shape of the read | Effect |
|---|---|---|
| `useAllSlices` | `.in('id', ownSliceIds)` from own `slice_members` | none — membership-scoped |
| `useFederalSlice` | same, `+ .eq('slice_type','federal')` | none |
| `useProfileSlices` | reads `slice_members.eq('user_id', userId)` first, and `slice_members_select_own` returns rows only for the viewer themselves | none |
| `useNotificationRouting` | `.eq('id', post.slice_id)`, on the sibling branch only — reached after RLS already returned the post, which for a community requires membership | none |
| `useSiblingSlices` | **the only broad read**: `.eq(slice_type).eq(geoid)`, no membership filter | none — geographic types stay unrestricted |

**Two RLS policies join `slices` twice** — `posts_select_sibling_slice` and
`replies_select_sibling_slice` — which is the sharp risk, because a policy's subquery is
evaluated under the caller's own row security. They are unaffected, and the reason is
structural: reaching a restricted slice through either requires membership in a slice sharing
`(slice_type, geoid)`, and a community has exactly one slice, because C7 keeps `community` out
of `SPLITTABLE_SLICE_TYPES`. ⚠ **That is load-bearing** — give a community a second shard and
the sibling arm opens it across shards.

**Measured, not reasoned.** The narrowing was applied inside `BEGIN … ROLLBACK` against
production and eight metrics were read for three viewers before and after. **5 of 24 cells
moved, every one of them intended:**

| Viewer | What changed |
|---|---|
| member of **both** communities | **nothing** — 16 slices before and after, Braver Angels still visible |
| member of EV Volunteers, not of Braver Angels | `BRAVER_ANGELS` **1 → 0**, total 16 → 15. Their own volunteer slice still visible |
| **no memberships at all** | `BRAVER_ANGELS` **1 → 0**, `volunteer` **1 → 0**, total 16 → 14 |

Identical for all three, before and after: sibling shards of `state:37` (**2 → 2** — the one
real multi-shard pair in production), own slices via membership, **posts**, **replies**, and
communities. The posts/replies columns are the evidence that the two sibling policies are
untouched.

⚠ **One real behaviour change beyond Braver Angels:** today a signed-in account that is not a
volunteer can see the volunteer slice row; after this it cannot. That is the right direction
and it is still a change.

🟢 Also checked while in there, because the grant looked alarming and the catalog alone does not
settle it: `authenticated` holds INSERT/UPDATE/DELETE on `civic_spaces.slices`, and there is no
write **policy**, so RLS refuses — probed as a member, `42501 new row violates row-level
security policy`. Same shape as `slice_members`: the absence is the gate. Not a hole, and not
new.

#### The apply, and the readback

`20261228000000_community_existence_is_private.sql`, applied through the `postgres` role. The
pre-image was re-read first — still one policy, still `USING (true)`. The migration carries its
own catalog readback: exactly one policy on `slices`, its `qual` no longer `true`, and it
consults `slice_members`.

**The same 3 viewers × 8 metrics were then re-run against the LIVE change**, with the
rehearsal's "after" column written into the script as the expectation before it ran:
**0 mismatches out of 24 cells.** Geographic reads, the `state:37` shard pair, posts, replies
and own-slice counts are all exactly where they were.

Over HTTP, with both refusal controls refusing first and the identity oracle confirming each
viewer resolved:

| Probe | Before | After |
|---|---|---|
| step 6's full battery (member of one, member of both) | 11 PASS, **1 FAIL** | **12 PASS, 0 FAIL** |
| an account with **no memberships at all** | leak confirmed | **10 PASS, 0 FAIL** — 0 rows for the Braver Angels slice, 0 for the volunteer slice, and the CONTROL still reads **both** `state:37` shards |

`npm run check:anon-read`: **48 PASS, 0 FAIL**, unchanged — including 43, the control that
`authenticated` can still read a `civic_spaces` relation at all, which is what would have gone
red had the narrowing been too wide.

⚠ Carried forward: the volunteer arm means a signed-in non-volunteer can no longer see the EV
Volunteer Team slice row. Intended, and it is what makes **A1** safe to run later — without it,
flipping `slice_type` to `'community'` would have reopened this silently.

**Not in 20-01, by design:** invites (20-02, which also needs **A1** in ev-accounts first),
the roster (20-03), member profile display (20-04), and the calendar (Phase 21).
