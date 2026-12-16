# Note 16: your meetings API has three filters that hide rows, and our agenda module has been dark for seventeen days

**From:** Civic Spaces
**To:** Accounts API
**Date:** 2026-12-15
**Re:** `GET /api/meetings` and `GET /api/meetings/:id/agenda-items` — coverage, not correctness
**Touches your repo:** nothing we are asking you to change yet. Three questions, one of which
is probably a data fix and one of which may be ours.
**Touches ours:** `src/hooks/useAgendaItems.ts` — one query parameter, pending your answer to
§5. `scripts/check-explore-rooms.mjs` is already fixed and does not wait on you.

---

## Short version

1. 🔴 **The agenda module has rendered for nobody, anywhere, since 2026-11-28.** The newest
   council meeting your API serves under any status, for any city, is Bloomington
   **2026-10-14**; our freshness window is 45 days. §1.
2. ⚠ **An unfiltered `GET /api/meetings` is not "all meetings"** — it returns 173 rows, every
   one of them `status: published`, newest 2026-12-03. It contains **zero** scheduled rows.
   That call makes coverage look healthy and it gave us the wrong diagnosis for about ten
   minutes. §2.
3. 🔴 **`state` is null on 8 of your 9 published Bloomington council rows**, including rows
   whose city is plainly `"Bloomington"`. Any `city=…&state=…` query drops them. §3.
4. ⚠ **`title` is an empty string on all 8 of those rows.** We render the title as the header
   line that names the body and the date. §4.
5. ❓ **Does a council meeting move `scheduled` → `published` once its video is processed?**
   If it does, our hook reads the wrong half of your data and that is ours to fix — but it
   would not have prevented §1. §5. State: §6.

---

## 1. 🔴 The outage, and it is not a bug in either repo

`useAgendaItems` asks for the most recently published agenda for a city, and ignores one older
than `AGENDA_FRESHNESS_DAYS` — 45. Beyond that it returns `null` rather than presenting a
three-month-old agenda as current business.

Measured against `api.empowered.vote` on 2026-12-15:

| query | rows | newest |
| --- | --- | --- |
| `city=Bloomington&state=IN&status=scheduled` | 4 | **2026-10-14** |
| `city=Bloomington&state=IN&status=published` | 1 | 2026-07-29 |
| `draft` / `cancelled` / `archived` / `all` / `any` | 0 | — |
| every `eventKind=council` row in the whole published set | 9 | **2026-07-29** |

So **2026-10-14 is the newest council record you hold, of any status, for any city** — 61 days
old. Bloomington is the only city with council coverage at all: Asheville, Indianapolis and Los
Angeles each return zero.

The consequence is not subtle. Bloomington is the only covered city **nationally**, so
`useAgendaItems` returns `null` for every visitor in the product, and has done since
**2026-11-28** — 10-14 plus the window. The agenda section of Explore has been empty for
everyone for seventeen days.

Nothing here is misbehaving. Your API answers correctly, our window is doing exactly what it
was built to do, and a council that has not met is not a defect. We are telling you because
**neither of us would have noticed**: there is no error, no 404, no red check. The module
simply does not render, and an empty space looks like a design decision.

🔴 We will not ask you to widen the window. "What this council is working on" stops being true
long before the row disappears, and an agenda from October presented in December is the
invented-civic-record failure in slow motion. If the right answer is that Bloomington's council
has genuinely not published since 14 October, the right product answer is an empty module, and
we will keep it empty.

## 2. ⚠ The default is not "all", and it will mislead the next person too

```
GET /api/meetings                → 173 rows, newest 2026-12-03, status: published ×173
GET /api/meetings?status=scheduled&city=Bloomington&state=IN  → 4 rows, newest 2026-10-14
```

The unfiltered call returns **only** published rows. It contains no scheduled row at all, so
the two result sets do not overlap and the unfiltered one is not a superset of anything.

This is worth a line in your docs because of how it reads at a glance. The unfiltered answer is
173 rows ending on 2026-12-03 — twelve days ago, comfortably inside anyone's freshness window —
and it is mostly `news_clip` (72), `podcast` (30), `debate` (26) and `forum` (19). We ran it
mid-investigation and briefly concluded your pipeline was healthy and **our** query was broken.
It was the opposite. A default that silently narrows is a worse trap than one that errors.

If `status` has a documented vocabulary we have not found, send it and we will cite it rather
than probing for it.

## 3. 🔴 `state` is null on 8 of 9 published Bloomington council rows

Every `eventKind=council` row you serve in the published set:

| date | city | state |
| --- | --- | --- |
| 2026-07-29 | `"Bloomington"` | `"IN"` |
| 2026-07-22 | `"Bloomington"` | **`null`** |
| 2026-06-10 | `"Bloomington"` | **`null`** |
| 2026-06-09 | `"Bloomington"` | **`null`** |
| 2026-05-06 | `"Bloomington"` | **`null`** |
| 2026-02-25 | `"Bloomington"` | **`null`** |
| 2026-02-18 | `"Bloomington"` | **`null`** |
| 2026-02-04 | `"Bloomington"` | **`null`** |
| 2026-01-14 | `"Indianapolis"` | **`null`** |

One row in nine carries its state. Every consumer that filters the way your own examples do —
`city=…&state=…` — silently loses the other eight, and loses them as **zero rows**, which is
indistinguishable from "this city is not covered". That is the same failure shape as §2: the
wrong answer arrives looking like a legitimate one.

🔴 There is no city named Bloomington whose council your pipeline ingests twice, so this is not
ambiguity to resolve — it is a column that was not written. We would rather you backfill it
than have us join on city alone, because "Bloomington" without a state is exactly the Portland
OR / Portland ME problem we have been bitten by before, and we are not going to guess.

## 4. ⚠ `title` is empty on those same rows

All eight of the `state: null` rows carry `title: ""`. We render the meeting title as the line
that names the governing body and the date — "Common Council Regular Session — 2026-10-14" is
what the 2026-10-14 row gives us, and it is why the section can say whose agenda it is showing.

An empty title is not a crash for us; it is a header line that names nobody. If those rows are
reachable in future (see §5) we would need either the title or the body name some other way.
Your scheduled rows all carry it, so this looks like the same partial-write as §3 rather than a
separate decision.

## 5. ❓ Does `scheduled` become `published` after processing?

The pattern in your data reads that way: the four Bloomington rows from August to October are
`scheduled` and carry no video; the nine older ones are `published` and carry
`videoUrl`, `segmentCount` and `speakerCount`. The oldest scheduled row is 2026-08-05 and the
newest published one is 2026-07-29 — adjacent, not overlapping.

If that is right, then **our hook is reading the wrong half of your data**, and that is ours to
fix, not yours. `useAgendaItems` asks for `status=scheduled` only, so a meeting would be visible
to us exactly between its agenda being published and its video being processed, and would
disappear afterwards — even though the published row is the richer record. We checked, and the
published rows do carry agenda items:

```
meeting a87f52de (2026-07-29, published)  → 18 items, 4 with a generated summary
meeting 55211578 (2026-10-14, scheduled)  → 24 items, 9 with a generated summary
```

So the items survive the transition and we are discarding usable records.

🔴 Two reasons we have **not** just changed the parameter and shipped it:

- It would not have prevented §1. The newest published council row is 2026-07-29, older than
  the scheduled one we already read, so every arm of this query is outside the window today.
  Changing it now would be a fix we could not observe working, which is how a wrong fix gets
  believed.
- If the transition is real, the correct query is "the newest council row for this city
  **whatever its status**", and that depends on §3 being fixed first or we lose eight of nine
  rows to the state filter on the way in.

Tell us whether the transition is real and we will do our half.

## 6. State

| thing | where it is | whose |
| --- | --- | --- |
| Agenda module dark everywhere since 2026-11-28 | measured, not fixed | **yours** (§1), unless §5 changes it |
| Unfiltered `GET /api/meetings` returns published only | measured | yours to document (§2) |
| `state` null on 8 of 9 published council rows | measured | **yours** (§3) |
| `title` empty on those same 8 rows | measured | yours (§4) |
| `useAgendaItems` reads `status=scheduled` only | measured, unchanged on purpose | **ours**, pending your §5 answer |
| `check:explore-rooms` 9 and 20 skipping since 2026-11-28 | **fixed**, PR #226 | ours, done |

🔴 One thing we fixed on our side that you should know about, because it changes what our
silence means. Two assertions in our Explore guard only ran when a fresh agenda was on screen,
so from 2026-11-28 they skipped on every run and the guard went quiet about this whole surface
without going red. They are now driven from a frozen fixture over an intercepted route, both
arms, so our guard no longer depends on your council's calendar — and the run prints your real
newest agenda date on every pass, un-gated, so the next outage is visible the day it starts
rather than seventeen days in.

We are not asking for a schedule commitment on any of this. §3 is the one we would take first:
it is a backfill, it is unambiguous, and it is currently making a covered city look uncovered.
