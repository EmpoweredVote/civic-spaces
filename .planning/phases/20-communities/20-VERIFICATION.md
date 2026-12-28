# Phase 20-01 — Verification

**Branch:** `feat/20-01-communities`, cut from `23afbb8`.
**Plan:** `20-01-PLAN.md` · **Design:** `20-DESIGN.md`
**Status:** Tasks 1–4 done. **Task 5 (production apply) NOT RUN — it is Chris's to authorise.**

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

## Left for Task 5 — Chris gates it

🔴 `mcp__supabase-local` **is production**. Do not run any of this because the plan contains it.

1. Apply `20261227000000_communities.sql` (DDL through the `postgres` role).
2. Read back on **row counts**: two tables; `communities` = 2 rows; exactly one
   `('community','BRAVER_ANGELS')` and still exactly one `('volunteer','VOLUNTEER')` — two
   volunteer rows would mean A1 ran out of order and the engine has forked the space.
   Confirm `authenticated` holds **SELECT only** on both.
3. Seed the user-keyed rows by hand: Chris's membership and moderatorship of Braver Angels,
   and Chris's and Candrews's moderatorship of EV Volunteers.
   🔴 **Resolve each id from `connected_profiles.display_name` and confirm exactly one row
   before writing** — `chrisandrewsedu` is a username, and a moderator row written with one
   matches nothing and grants nothing, silently.
   🔴 **No id goes into any file in this repo.** It is public.
4. `npm run check:anon-read` — the anon-executable DEFINER set must still be exactly the four
   public RPCs.
5. Mint a viewer JWT for a member in neither community and read Braver Angels' slice: **zero
   rows**. That is goal 4, and the one claim a green type-check cannot support.

**Not in 20-01, by design:** invites (20-02, which also needs **A1** in ev-accounts first),
the roster (20-03), member profile display (20-04), and the calendar (Phase 21).
