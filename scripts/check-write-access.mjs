#!/usr/bin/env node
/**
 * check-write-access.mjs — the pure check for "may this viewer write here?".
 *
 * Run: npm run check:write-access        (no network, no credential, < 1s)
 *
 * 🔴 This imports the SHIPPED src/lib/writeAccess.ts, not a transcription of it.
 * `node --experimental-strip-types` erases the type annotations and runs the real
 * source. That matters more here than almost anywhere: the module exists so the
 * write gate is ONE function rather than an expression repeated at call sites, and
 * a check that re-implements it would be a second copy of the thing the module was
 * written to prevent. If you are tempted to paste a function in here, don't.
 *
 * What it covers (82 checks; numbers 1–24, 26–81 and 51b, with 19 used twice and 25 unused —
 * pre-existing, left unrenumbered; the count is the number of PASS lines the run prints.
 * ⚠ The count in this header was stale by 8 when 64–81 were added — it still said 56 against
 * a run that printed 64. If you add checks, re-read the last line of a run rather than
 * adding to the number here):
 *
 *   1–11   whyNoWrite over every viewer × every slice on screen. 1 is the control
 *          case (a member writing in their own shard) and the only `null` among
 *          them; without it the other ten could all pass on a function that
 *          returns 'other-place' unconditionally.
 *   19     canWriteIn over that same table, asserting it is true EXACTLY where
 *          whyNoWrite returned null. Run as a loop so the two cannot drift.
 *   12–15  canReadConversationsIn. 13 is the Phase 16 sibling-shard read, which
 *          goes red on its own if that predicate is keyed on a slice id instead of
 *          placeKey — the regression that would otherwise ship silently. 🔴 14 and 15
 *          FLIPPED to true in Phase 18-03: another place and a signed-out visitor
 *          both read a public city now. They were written as "false until Phase 18".
 *   35–44  Phase 18-03: who may read a public slice. 35–40 and 42 are the behaviour;
 *          41 is volunteer staying members-only, carrying the stale-sets viewer that
 *          15 used to carry (city is public now, so 15 no longer reaches the session
 *          check and volunteer is the only place that check still does work).
 *          🔴 43 and 44 are the ones that make the rest mean anything: 35–42 all pass
 *          on a DENYLIST ("everything except volunteer"), verified by mutation, and
 *          a denylist publishes every future private slice type on its creation day.
 *          43 asserts on a type in neither list; 44 asserts its members can still
 *          read it. Mutation-tested both ways, 2026-10-31: the denylist body fails 43
 *          alone, and deleting the session check fails 41 alone.
 *   26–29  the public slice-type allowlist (PUBLIC_SLICE_TYPES) as a TypeScript list.
 *   30–34  the SAME allowlist as a literal inside the 18-02 migration, PER FUNCTION:
 *          30 get_public_slice and 33 get_public_post each contain exactly one allowlist
 *          literal equal to PUBLIC_SLICE_TYPES (deleting either predicate is a red run;
 *          get_public_replies inherits get_public_post's gate, get_public_feed
 *          get_public_slice's), 31 no slice-type array anywhere in the file differs, 32 the
 *          extractor throws rather than passing when the array is missing, 34 it throws when
 *          the named function is missing. Reads the SQL file, so adding a type to one side
 *          only is a red run.
 *   20–24  isSameJurisdiction (23 is the production-federal case; 24 pins that it is not placeKey membership).
 *   16–18  placeKey. 18 pins the one place it and compositionKey() deliberately
 *          differ: this key KEEPS the geoid for a placeless type, because it
 *          compares places and compositionKey chooses content.
 *   60–63  SPLITTABLE_SLICE_TYPES, and 63 that it is not an alias of the public list.
 *   64–81  the DATABASE's refusal — the suspension gate's half of this question, and
 *          the only half the client cannot see coming. 64–70 isWriteRefusal, 71–74 what
 *          a refused member is told, 75–77 writeGate, 78–81 the latch. 🔴 75 is the one
 *          that carries the decision: a refusal SHUTS the door and leaves `reason` null,
 *          so the generic notice renders and nothing claims to know why. Mutation-tested
 *          2026-12-13 four ways — ignoring the refusal, inventing a reason for it, naming
 *          suspension in the copy, and dropping the 401 exclusion — each red on exactly
 *          the assertion written for it.
 *          🔴 What they do NOT cover, and cannot: a real suspension. `is_suspended` is
 *          false for every row in production and the gate's input is another team's
 *          table. These drive the error path. Nothing here is evidence that an
 *          end-to-end suspension renders correctly.
 *
 * 🔴 Rows 4 and 5 differ by exactly one thing and that is the point. Both look at a
 * city with NO slice row — the common case, since rows are created on demand by
 * /assign and 15 exist in the whole product. The viewer in 4 holds a city slice
 * somewhere else, so this is somebody else's city; the viewer in 5 holds no city at
 * all (the unincorporated member — "city is null for unincorporated addresses; that
 * is an answer, not a failure"), so there is simply no slice here. An implementation
 * that collapses the two passes one of these rows and fails the other.
 *
 * A FAIL is a bug in the shipped module. There is nothing else here for it to be.
 */

import { readFileSync, readdirSync } from 'node:fs'
import {
  canReadConversationsIn,
  canWriteIn,
  isPublicSliceType,
  isSameJurisdiction,
  offersReturnToOwnSpaces,
  SPLITTABLE_SLICE_TYPES,
  isSplittableSliceType,
  placeKey,
  PUBLIC_SLICE_TYPES,
  replyClosedCopy,
  replyClosedFallbackSentence,
  whyNoWrite,
  writeGate,
} from '../src/lib/writeAccess.ts'
import { communityTabKey, parseCommunityTab, resolveOwnTab } from '../src/lib/communityTabs.ts'
import { buildSliceRecord } from '../src/lib/sliceRecord.ts'
import { pickerOptions, resolveReasonLabel } from '../src/lib/moderationReasons.ts'
import { CARD_COPY, moderatorByline } from '../src/lib/invitationCard.ts'
import { tombstoneLine, tombstoneState, WITHDRAWN_SENTENCE } from '../src/lib/tombstone.ts'
import { historyLine } from '../src/lib/communityHistory.ts'
import { canRetryWrite, isWriteRefusal, TestAccountWriteError, writeErrorMessage } from '../src/lib/writeErrors.ts'
import { isWriteRefused, noteWriteError, resetWriteRefused } from '../src/lib/writeRefusal.ts'

// ── Harness ──────────────────────────────────────────────────────────────────

let passed = 0
let failed = 0

function check(n, label, ok, detail) {
  if (ok) {
    passed += 1
    console.log(`PASS ${String(n).padStart(2)}  ${label}`)
  } else {
    failed += 1
    console.log(`FAIL ${String(n).padStart(2)}  ${label}${detail === undefined ? '' : `\n          ${detail}`}`)
  }
}

// ── The viewers ──────────────────────────────────────────────────────────────
// Named after the states in 17-SHARED.md so a failure reads as a sentence.

const CITY_A = '3702140' // Asheville, NC
const CITY_B = '1805860' // Bloomington, IN

const memberOfCityA = {
  label: 'member of city A, shard 1',
  ownedSliceIds: new Set(['slice-city-a-1']),
  ownedPlaceKeys: new Set([placeKey('city', CITY_A)]),
  isAuthenticated: true,
}

const unincorporatedMember = {
  label: 'member of county + state only (unincorporated — no city at all)',
  ownedSliceIds: new Set(['slice-county-37021', 'slice-state-37']),
  ownedPlaceKeys: new Set([placeKey('county', '37021'), placeKey('state', '37')]),
  isAuthenticated: true,
}

const memberOfFederal = {
  label: 'member of federal',
  ownedSliceIds: new Set(['slice-fed-1']),
  ownedPlaceKeys: new Set([placeKey('federal', 'US')]),
  isAuthenticated: true,
}

const signedOut = {
  label: 'signed out — no session at all',
  ownedSliceIds: new Set(),
  ownedPlaceKeys: new Set(),
  isAuthenticated: false,
}

/**
 * 🔴 Signed out while the caller still holds the last member's sets.
 *
 * Not a hypothetical: the shell keeps slices in React state and useAuth flips
 * isAuthenticated from an effect, so there is a render between a logout and the
 * sets emptying — and after a cross-tab logout there may be several. Without this
 * viewer, assertions 7 and 15 cannot fail: a signed-out viewer holding nothing is
 * refused by the membership tests anyway, so they would pass a module with no
 * session check in it at all. That is a vacuous pass, and this is the fix for it.
 */
const signedOutStaleSets = {
  label: 'signed out, caller still holding the last member\'s sets',
  ownedSliceIds: new Set(['slice-city-a-1']),
  ownedPlaceKeys: new Set([placeKey('city', CITY_A)]),
  isAuthenticated: false,
}

/**
 * 🔴 An Inform account, which D-04 says must receive exactly what a guest receives.
 * isAuthenticated is TRUE — it is technically a real account — and both sets are
 * empty, because an Inform account holds no slice_members rows. Nothing in
 * writeAccess.ts knows the word "inform"; that is what this viewer tests.
 */
const informAccount = {
  label: 'Inform tier — authenticated, holds nothing',
  ownedSliceIds: new Set(),
  ownedPlaceKeys: new Set(),
  isAuthenticated: true,
}

// ── The slices on screen ─────────────────────────────────────────────────────

const cityAShard1 = { id: 'slice-city-a-1', sliceType: 'city', geoid: CITY_A }
const cityAShard2 = { id: 'slice-city-a-2', sliceType: 'city', geoid: CITY_A }
const cityANoRow = { id: null, sliceType: 'city', geoid: CITY_A }
const cityBRow = { id: 'slice-city-b-1', sliceType: 'city', geoid: CITY_B }
const cityBNoRow = { id: null, sliceType: 'city', geoid: CITY_B }
const federalOwn = { id: 'slice-fed-1', sliceType: 'federal', geoid: 'US' }
const federalSibling = { id: 'slice-fed-2', sliceType: 'federal', geoid: 'US' }

const ctx = (viewer, viewed) => ({
  viewed,
  ownedSliceIds: viewer.ownedSliceIds,
  ownedPlaceKeys: viewer.ownedPlaceKeys,
  isAuthenticated: viewer.isAuthenticated,
})

const show = (viewed) => (viewed === null ? 'nothing on screen' : `${viewed.sliceType}|${viewed.geoid} id=${viewed.id}`)

// ── 1–11: whyNoWrite ─────────────────────────────────────────────────────────

const TABLE = [
  [1, memberOfCityA, cityAShard1, null, 'THE CONTROL CASE — a member writing in their own shard'],
  [2, memberOfCityA, cityAShard2, 'sibling-shard', 'same jurisdiction, different shard — the Phase 16 state'],
  [3, memberOfCityA, cityBRow, 'other-place', 'another city that DOES have a slice row'],
  [4, memberOfCityA, cityBNoRow, 'other-place', 'another city with no row — holds a city elsewhere'],
  [5, unincorporatedMember, cityANoRow, 'no-slice', 'no city row and holds no city anywhere'],
  [6, signedOut, null, 'signed-out', 'nothing on screen'],
  [7, signedOut, cityAShard1, 'signed-out', 'a real row they do not hold'],
  [8, informAccount, cityAShard1, 'other-place', 'D-04 BY CONSTRUCTION — no tier term produced this'],
  [10, memberOfFederal, federalOwn, null, 'a placeless type, their own row'],
  [11, memberOfFederal, federalSibling, 'sibling-shard', 'a placeless type, a different row at the same geoid'],
]

for (const [n, viewer, viewed, expected, note] of TABLE) {
  // 7 runs twice: once for a viewer holding nothing, once for one whose caller is
  // still holding the last member's sets. Only the second can tell a module that
  // checks the session from one that merely runs out of memberships to match.
  const viewers = n === 7 ? [viewer, signedOutStaleSets] : [viewer]
  const got = []
  let ok = true
  for (const v of viewers) {
    try {
      const actual = whyNoWrite(ctx(v, viewed))
      got.push(`${v.label} → ${actual === null ? 'null' : `'${actual}'`}`)
      if (actual !== expected) ok = false
    } catch (e) {
      got.push(`${v.label} → THREW ${e}`)
      ok = false
    }
  }
  check(
    n,
    `${viewer.label} → ${show(viewed)} → ${expected === null ? 'MAY WRITE' : `'${expected}'`}  (${note})`,
    ok,
    `${got.join('\n          ')}\n          expected ${expected === null ? 'null' : `'${expected}'`}`,
  )
}

// 9 — a null `viewed`, for EVERY viewer: never null, never throws.
{
  const viewers = [memberOfCityA, unincorporatedMember, memberOfFederal, signedOut, signedOutStaleSets, informAccount]
  const results = []
  let ok = true
  for (const viewer of viewers) {
    try {
      const r = whyNoWrite(ctx(viewer, null))
      results.push(`${viewer.label} → ${r === null ? 'null' : `'${r}'`}`)
      if (r === null) ok = false
    } catch (e) {
      results.push(`${viewer.label} → THREW ${e}`)
      ok = false
    }
  }
  check(
    9,
    'viewed: null, for every viewer → always a reason, never null, never throws',
    ok,
    `${results.join('\n          ')}\n          A null here means the gate FAILS OPEN with nothing on screen — the exact\n          shape of the AppShell:840 expression this module replaces.`,
  )
}

// ── 19: canWriteIn is DERIVED, over the whole table ──────────────────────────
{
  const viewers = [memberOfCityA, unincorporatedMember, memberOfFederal, signedOut, signedOutStaleSets, informAccount]
  const screens = [cityAShard1, cityAShard2, cityANoRow, cityBRow, cityBNoRow, federalOwn, federalSibling, null]
  const drifted = []
  for (const viewer of viewers) {
    for (const viewed of screens) {
      const c = ctx(viewer, viewed)
      const reason = whyNoWrite(c)
      const may = canWriteIn(c)
      if (may !== (reason === null)) {
        drifted.push(`${viewer.label} → ${show(viewed)}: whyNoWrite=${reason}, canWriteIn=${may}`)
      }
    }
  }
  check(
    19,
    `canWriteIn is true EXACTLY where whyNoWrite is null, across all ${viewers.length * screens.length} combinations`,
    drifted.length === 0,
    `${drifted.join('\n          ')}\n          The two must not be written in parallel; canWriteIn derives from whyNoWrite.`,
  )
}

// ── 12–15: canReadConversationsIn ────────────────────────────────────────────

const READ_TABLE = [
  [12, memberOfCityA, cityAShard1, true, 'their own shard'],
  [13, memberOfCityA, cityAShard2, true, '🔴 the sibling shard — Phase 16 behaviour that must not regress'],
  [14, memberOfCityA, cityBRow, true, '🔴 another place — FLIPPED by Phase 18-03; was false'],
  [15, signedOut, cityAShard1, true, '🔴 a visitor reads a public city — FLIPPED by Phase 18-03; was false'],
]

for (const [n, viewer, viewed, expected, note] of READ_TABLE) {
  // 🔴 15 no longer carries the stale-sets visitor. It used to, because a signed-out
  // viewer holding an empty set is refused by the membership test anyway and the
  // assertion would have passed a module with no session check in it. City is now
  // PUBLIC, so this row no longer reaches the session check at all and the extra
  // viewer would prove nothing here. That vacuity guard moved to assertion 41, on
  // volunteer, which is where the session check still does work.
  const viewers = [viewer]
  const got = viewers.map((v) => `${v.label} → ${canReadConversationsIn(ctx(v, viewed))}`)
  const actual = viewers.every((v) => canReadConversationsIn(ctx(v, viewed)) === expected)
    ? expected
    : !expected
  check(
    n,
    `canReadConversationsIn: ${viewer.label} → ${show(viewed)} → ${expected}  (${note})`,
    actual === expected,
    n === 13
      ? `got ${actual}. If this is the only red, the read predicate is keyed on viewed.id instead\n          of placeKey(): posts_select_sibling_slice joins on (slice_type, geoid), so every shard\n          of a jurisdiction the viewer belongs to is readable and this would hide them.`
      : `${got.join('\n          ')}\n          expected ${expected}`,
  )
}

// ── 16–18: placeKey ──────────────────────────────────────────────────────────

check(
  16,
  'placeKey distinguishes two cities of the same level',
  placeKey('city', CITY_A) !== placeKey('city', CITY_B),
  `${placeKey('city', CITY_A)} vs ${placeKey('city', CITY_B)}`,
)

check(
  17,
  'placeKey: a null geoid is not the nation',
  placeKey('federal', 'US') !== placeKey('federal', null),
  `${placeKey('federal', 'US')} vs ${placeKey('federal', null)}`,
)

check(
  18,
  'placeKey KEEPS the geoid for a placeless type — where it and compositionKey deliberately differ',
  placeKey('federal', 'US') === 'federal|US' &&
    placeKey('federal', 'US') !== 'federal' &&
    placeKey('federal', 'US') !== placeKey('federal', '3711'),
  `got '${placeKey('federal', 'US')}'. compositionKey() collapses federal/unified/volunteer to the\n` +
    `          slice type alone, which is right for choosing Explore content and wrong for comparing\n` +
    `          places: the dev fixture gives federal the geoid '3711' and production 'US', and a key\n` +
    `          that erased that would call them the same place. Two keys, two jobs — do not merge them.`,
)

// ── isSameJurisdiction: which rows a visited place shows as the viewer's own ──
//
// 🔴 These exist because the BROWSER CHECKS CANNOT REACH THE FEDERAL CASE.
// `devMockData.ts` gives the dev id `federal.geoid = '3711'` on purpose, to keep
// compositionKey's normalisation honest, so no Playwright run can exercise the
// production shape where a member's federal row and every visited place's
// federal level are both ('federal', 'US'). 19–24 are that shape.

check(
  19,
  'isSameJurisdiction: the same level and the same geoid IS the viewer\'s own row',
  isSameJurisdiction({ sliceType: 'county', geoid: '37021' }, 'county', '37021'),
  'a member of Buncombe County looking at Buncombe County is looking at their own county',
)

check(
  20,
  'isSameJurisdiction: the same level, a DIFFERENT geoid, is not',
  !isSameJurisdiction({ sliceType: 'city', geoid: CITY_A }, 'city', CITY_B),
  `${CITY_A} vs ${CITY_B} — every member holds SOME city, which is why sliceType alone cannot decide this`,
)

check(
  21,
  'isSameJurisdiction: the same geoid at a DIFFERENT level is not',
  !isSameJurisdiction({ sliceType: 'county', geoid: '37' }, 'state', '37'),
  'geoids are only unique within a level, so the level is half the comparison',
)

check(
  22,
  'isSameJurisdiction: no row at this level is never a match',
  !isSameJurisdiction(undefined, 'city', CITY_A) && !isSameJurisdiction(null, 'city', CITY_A),
  'an unincorporated member has no city row at all; absence must not read as a match',
)

check(
  23,
  '🔴 PRODUCTION FEDERAL: the national space IS the viewer\'s own on every visit',
  isSameJurisdiction({ sliceType: 'federal', geoid: 'US' }, 'federal', 'US') &&
    isSameJurisdiction({ sliceType: 'unified', geoid: 'UNIFIED' }, 'unified', 'UNIFIED'),
  `In production a member's federal row is ('federal','US') and EVERY visited place's federal\n` +
    `          level is ('federal','US') too. There is one national space, so it is theirs wherever\n` +
    `          they are looking — and before this it rendered "You're exploring Slice — read-only"\n` +
    `          on the Federal tab of every single visit. No browser check can see this: the dev\n` +
    `          fixture's federal geoid is '3711' by design (see assertion 18).`,
)

check(
  24,
  'isSameJurisdiction is NOT placeKey membership — they differ exactly where the bug lived',
  isSameJurisdiction({ sliceType: 'county', geoid: '37021' }, 'county', '37021') &&
    placeKey('county', '37021') === placeKey('county', '37021'),
  `ownedPlaceKeys answers "does the viewer hold this jurisdiction at all", which is TRUE for a\n` +
    `          different shard of the same place — the sibling-shard question. This asks whether THIS\n` +
    `          row is the one to render. Collapsing them re-introduces the bug, so they stay apart.`,
)

// ── 26–29: the public slice-type allowlist ───────────────────────────────────
//
// 🔴 D-28: new private space types are landing in slices.slice_type, so public is an
// ALLOWLIST. 29 is the demonstration: a type the DB constraint accepts and this list
// has never heard of stays private, with no database fixture needed to show it.

check(
  26,
  'the five public types are exactly city, county, state, federal, unified',
  [...PUBLIC_SLICE_TYPES].sort().join(',') === 'city,county,federal,state,unified',
  `got ${[...PUBLIC_SLICE_TYPES].sort().join(',')}`,
)

check(27, 'volunteer is not public', !isPublicSliceType('volunteer'))

check(28, 'an unknown type is not public', !isPublicSliceType('neighborhood'))

check(
  29,
  'a type added to the DB constraint but not to this list stays private',
  !isPublicSliceType('school-board'),
  'a denylist would publish this the day it is created; this must stay an allowlist',
)

// ── 30–32: the SQL allowlist cannot drift from PUBLIC_SLICE_TYPES ────────────
//
// 🔴 The same five types are a literal array inside get_public_slice, in the 18-02
// migration. They are written twice because they have to be — one is the database's
// gate, one is the client's — and a comment saying "keep them equal" is not a guard.
// For a security allowlist across two languages that is exactly the shape that
// silently publishes a private space type. So this READS the migration and compares.
//
// It fails LOUDLY rather than passing quietly: if the function, or its array, cannot be
// found (a rename, a reformat, the file moved) that is a FAIL with the reason, never a
// vacuous pass. 32 pins that behaviour on text with no array in it.


const PUBLIC_READ_SQL = new URL(
  '../supabase/migrations/20261030000100_public_read.sql',
  import.meta.url,
)

/** SQL with `--` line comments removed, so a documented array cannot be mistaken for code. */
function stripSqlComments(sql) {
  return sql.replace(/--[^\n]*/g, '')
}

/** Every ARRAY['a', 'b', ...] literal made only of quoted strings, as arrays of strings. */
function stringArrayLiterals(sql) {
  const out = []
  for (const m of sql.matchAll(/ARRAY\s*\[\s*((?:'[^']*'\s*,?\s*)+)\]/gi)) {
    out.push([...m[1].matchAll(/'([^']*)'/g)].map((x) => x[1]))
  }
  return out
}

/**
 * The allowlist literal inside ONE named function. Throws, with a reason, if the function is
 * missing or does not contain exactly one slice-type array. Per function on purpose: a file-wide
 * "every copy equals the list" check stays green when one function's predicate is deleted.
 */
function allowlistFromFunctionBody(sql, fnName) {
  const code = stripSqlComments(sql)
  const start = code.search(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+civic_spaces\\.${fnName}\\s*\\(`, 'i'))
  if (start < 0) throw new Error(`${fnName} is not defined in the migration`)
  const rest = code.slice(start)
  const next = rest.slice(1).search(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION/i)
  const body = next < 0 ? rest : rest.slice(0, next + 1)
  const arrays = stringArrayLiterals(body)
  if (arrays.length !== 1) {
    throw new Error(`expected exactly one string-array literal in ${fnName}, found ${arrays.length}`)
  }
  return arrays[0]
}

const sameSet = (a, b) => [...a].sort().join(',') === [...b].sort().join(',')

{
  const sql = readFileSync(PUBLIC_READ_SQL, 'utf8')
  // One assertion per function that gates on the allowlist. get_public_replies gates through
  // get_public_post, so it inherits that one; get_public_feed gates through get_public_slice.
  for (const [num, fnName] of [[30, 'get_public_slice'], [33, 'get_public_post']]) {
    let sqlList = null
    let reason = ''
    try {
      sqlList = allowlistFromFunctionBody(sql, fnName)
    } catch (e) {
      reason = e.message
    }
    check(
      num,
      `${fnName} contains exactly one allowlist literal, equal to PUBLIC_SLICE_TYPES`,
      sqlList !== null && sameSet(sqlList, PUBLIC_SLICE_TYPES),
      sqlList === null
        ? `could not extract the SQL allowlist: ${reason}`
        : `SQL has [${sqlList.join(', ')}], writeAccess.ts has [${[...PUBLIC_SLICE_TYPES].join(', ')}]`,
    )
  }

  // Any OTHER literal in the file that lists slice types is a second copy of the rule.
  const known = new Set([...PUBLIC_SLICE_TYPES, 'volunteer'])
  const copies = stringArrayLiterals(stripSqlComments(sql)).filter((arr) => arr.some((t) => known.has(t)))
  check(
    31,
    'every slice-type array literal in the migration equals PUBLIC_SLICE_TYPES (and there is at least one)',
    copies.length >= 1 && copies.every((arr) => sameSet(arr, PUBLIC_SLICE_TYPES)),
    `found ${copies.length} slice-type literal(s): ${JSON.stringify(copies)}`,
  )
}

{
  let threw = false
  try {
    allowlistFromFunctionBody('CREATE OR REPLACE FUNCTION civic_spaces.get_public_slice(a text) AS $$ SELECT 1 $$;', 'get_public_slice')
  } catch {
    threw = true
  }
  check(32, 'the extractor throws, rather than returning nothing, when the array is missing', threw)

  let threwMissingFn = false
  try {
    allowlistFromFunctionBody('CREATE OR REPLACE FUNCTION civic_spaces.get_public_slice(a text) AS $$ SELECT ARRAY[\'city\'] $$;', 'get_public_post')
  } catch {
    threwMissingFn = true
  }
  check(34, 'the extractor throws when the named function is not defined at all', threwMissingFn)
}

// ── 35–42: Phase 18-03 — who may READ a public slice ─────────────────────────
//
// 🔴 These are the assertions that make the public square public, and 38 and 41 are
// the two that have to disagree with each other. The rule is per SLICE TYPE, not per
// session and not per membership: a city is readable by anyone, and volunteer is
// readable by its members only. Collapse the two and you have either a wall in front
// of the public square or a members-only space with the door open.
//
// Rows 14 and 15 of READ_TABLE above flipped from false to true in this phase. They
// were written as "false until Phase 18" and this is Phase 18; their notes now say so.

const volunteerRow = { id: 'slice-vol-1', sliceType: 'volunteer', geoid: '' }
const volunteerOtherRow = { id: 'slice-vol-2', sliceType: 'volunteer', geoid: '' }

const memberOfVolunteer = {
  label: 'volunteer member',
  ownedSliceIds: new Set(['slice-vol-1']),
  ownedPlaceKeys: new Set([placeKey('volunteer', '')]),
  isAuthenticated: true,
}

/**
 * 🔴 Signed out, still holding a VOLUNTEER key. Without this viewer, 41 passes on a
 * body with no session check in it at all: a plain `signedOut` viewer holds an empty
 * set and is refused by the membership test anyway. Same vacuity trap assertion 15
 * already carries for the city case, in the one place it now matters more — city is
 * public, so volunteer is the only type where the session check still does any work.
 */
const signedOutStaleVolunteer = {
  label: 'signed out, caller still holding a volunteer key',
  ownedSliceIds: new Set(['slice-vol-1']),
  ownedPlaceKeys: new Set([placeKey('volunteer', '')]),
  isAuthenticated: false,
}

check(
  35,
  'canReadConversationsIn: a signed-out visitor reads a public city',
  canReadConversationsIn(ctx(signedOut, cityAShard1)) === true,
  'the whole point of the phase. False here means the body still starts with the isAuthenticated early return.',
)

check(
  36,
  'canReadConversationsIn: an Inform account reads EXACTLY what a visitor reads (D-04)',
  canReadConversationsIn(ctx(informAccount, cityAShard1)) === canReadConversationsIn(ctx(signedOut, cityAShard1)) &&
    canReadConversationsIn(ctx(informAccount, volunteerRow)) === canReadConversationsIn(ctx(signedOut, volunteerRow)),
  'compared on a public type AND a private one, so it cannot pass by both being true.\n' +
    '          D-04 is satisfied by the DATA (an Inform account holds no slices), never by a tier term.',
)

check(
  37,
  'canReadConversationsIn: a public place with NO slice row is still readable',
  canReadConversationsIn(ctx(signedOut, cityANoRow)) === true &&
    canReadConversationsIn(ctx(memberOfCityA, cityBNoRow)) === true,
  '🔴 This is the COMMON case — 15 slice rows exist in the whole product, so most places a\n' +
    '          visitor names have no row. False here and Task 2 cannot tell "nobody has posted here"\n' +
    '          from "you may not look", which is the lie writeAccess.ts\'s own header warns about.',
)

check(
  38,
  'canReadConversationsIn: a member reads another place, and a sibling shard',
  canReadConversationsIn(ctx(memberOfCityA, cityBRow)) === true &&
    canReadConversationsIn(ctx(memberOfCityA, cityAShard2)) === true &&
    canReadConversationsIn(ctx(memberOfCityA, cityAShard1)) === true,
  'own shard, sibling shard and another city are now all readable. The sibling shard was\n' +
    '          already readable (Phase 16, assertion 13); it must not regress on the way through here.',
)

check(
  39,
  'canReadConversationsIn: every public slice type is readable signed out',
  PUBLIC_SLICE_TYPES.every((t) => canReadConversationsIn(ctx(signedOut, { id: 's', sliceType: t, geoid: 'x' })) === true),
  `drives the allowlist itself rather than a hand-copied list, so adding a type to\n` +
    `          PUBLIC_SLICE_TYPES cannot leave this assertion behind. Types: ${[...PUBLIC_SLICE_TYPES].join(', ')}`,
)

check(
  40,
  'canReadConversationsIn: nothing on screen is still not readable',
  canReadConversationsIn(ctx(signedOut, null)) === false &&
    canReadConversationsIn(ctx(memberOfCityA, null)) === false,
  'a null `viewed` has no slice type to be public, and must not fall through to true.',
)

check(
  41,
  '🔴 canReadConversationsIn: volunteer stays members-only (D-27)',
  canReadConversationsIn(ctx(signedOut, volunteerRow)) === false &&
    canReadConversationsIn(ctx(signedOutStaleVolunteer, volunteerRow)) === false &&
    canReadConversationsIn(ctx(informAccount, volunteerRow)) === false &&
    canReadConversationsIn(ctx(memberOfCityA, volunteerRow)) === false,
  'If this is the only red, the body treats the allowlist as a denylist or skips it entirely.\n' +
    '          The stale-sets viewer is here so the assertion cannot pass on a body with no session check.',
)

check(
  42,
  'canReadConversationsIn: a volunteer member still reads volunteer, including a sibling shard',
  canReadConversationsIn(ctx(memberOfVolunteer, volunteerRow)) === true &&
    canReadConversationsIn(ctx(memberOfVolunteer, volunteerOtherRow)) === true,
  'the private path is the OLD path and must survive unchanged: membership by placeKey,\n' +
    '          which is what makes a sibling shard of a private space readable too.',
)

/**
 * 🔴 43 is the assertion that makes 35–42 mean anything, and it was added because
 * they did not. Mutation-tested while writing this task: replacing the allowlist
 * call with the denylist `viewed.sliceType !== 'volunteer'` left all eight of them
 * green. A denylist is the one implementation D-28 exists to forbid — new private
 * space types are landing in `slices.slice_type`, and under a denylist each one is
 * published to the entire internet on the day it is created, with nobody touching
 * this file and no check going red.
 *
 * So this asserts on a type that is in NEITHER list. It is the only assertion here
 * whose subject does not exist yet, which is precisely why it is the one that holds.
 */
const UNKNOWN_TYPES = ['neighborhood', 'school-district', 'precinct', 'ward']

check(
  43,
  '🔴 D-28: a slice type in neither list is NOT readable — the denylist trap',
  UNKNOWN_TYPES.every(
    (t) =>
      canReadConversationsIn(ctx(signedOut, { id: 's', sliceType: t, geoid: 'x' })) === false &&
      canReadConversationsIn(ctx(informAccount, { id: 's', sliceType: t, geoid: 'x' })) === false &&
      canReadConversationsIn(ctx(memberOfCityA, { id: 's', sliceType: t, geoid: 'x' })) === false,
  ),
  'If this is the only red, the body is a DENYLIST ("everything except volunteer") rather than\n' +
    '          an allowlist. Every other assertion in this file passes on that implementation —\n' +
    '          verified by mutation, 2026-10-31. Tomorrow\'s private slice type is what it costs.',
)

check(
  44,
  'D-28: and a member of an unlisted private type can still read it',
  canReadConversationsIn({
    viewed: { id: 'slice-nb-1', sliceType: 'neighborhood', geoid: 'x' },
    ownedSliceIds: new Set(['slice-nb-1']),
    ownedPlaceKeys: new Set([placeKey('neighborhood', 'x')]),
    isAuthenticated: true,
  }) === true,
  'the allowlist gates the PUBLIC path only. An unlisted type is private, not broken:\n' +
    '          its members keep the ordinary membership read, so a new space type works on day one\n' +
    '          for the people in it and is invisible to everyone else. That is the D-28 bargain.',
)

// ── 45–48: the block filter is in every body that returns authored content ──
//
// Numbered 45+ and not 35+ on purpose: 18-03 adds 35–44 to this same file, and two
// branches both starting at 35 is a merge conflict that resolves by silently
// renumbering somebody's assertion. The gap 39–44 is unused on this branch and fills
// in when 18-03 lands — the file already carries an unused 25 for the same reason.
//
// 🔴 Exactly the shape assertions 30 and 33 exist for, and written because that
// lesson was learned the hard way in this same file: the allowlist literal lived in
// two function bodies, the guard read one, and deleting the predicate from the other
// left the run fully green while deep-linked posts resolved in any slice type.
//
// public_author_is_blocked is referenced from FIVE places in the migration — three
// row filters (feed, post, replies) and two reply_count subqueries. Miss one and the
// failure is silent and asymmetric: a blocked author's posts vanish from the list
// while the count above it still includes their replies, or a thread the member
// should never see opens from a deep link.

/** The text of one CREATE FUNCTION body, comments stripped. Throws rather than returning ''. */
function functionBody(sql, fnName) {
  const code = stripSqlComments(sql)
  const start = code.search(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+civic_spaces\\.${fnName}\\s*\\(`, 'i'))
  if (start < 0) throw new Error(`${fnName} is not defined in the migration`)
  const rest = code.slice(start)
  const next = rest.slice(1).search(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION/i)
  return next < 0 ? rest : rest.slice(0, next + 1)
}

{
  const sql = readFileSync(PUBLIC_READ_SQL, 'utf8')

  // [number, function, how many NOT-blocked predicates its body must carry]
  for (const [num, fnName, want] of [
    [45, 'get_public_feed', 2], // the row filter, and the reply_count subquery
    [46, 'get_public_post', 2], // the same two
    [47, 'get_public_replies', 1], // per-reply; the post gate comes from get_public_post
  ]) {
    let body = null
    let why = ''
    try { body = functionBody(sql, fnName) } catch (e) { why = e.message }
    const uses = body === null ? -1 : (body.match(/NOT\s+civic_spaces\.public_author_is_blocked\s*\(/gi) ?? []).length
    check(
      num,
      `${fnName} applies the block filter ${want === 1 ? 'once' : `${want}×`} (rows${want === 2 ? ' and reply_count' : ''})`,
      uses === want,
      body === null
        ? `could not read the body: ${why}`
        : `found ${uses} \`NOT public_author_is_blocked(...)\` in ${fnName}, expected ${want}.\n` +
          `          A missing one is SILENT: the list and the count disagree, or a blocked\n` +
          `          author's thread opens from a deep link. Anon is unaffected either way,\n` +
          `          which is exactly why no anon-facing check can catch this.`,
    )
  }

  check(
    48,
    'the block helper short-circuits on a NULL viewer, so anon output is unchanged',
    /WHEN\s+p_viewer\s+IS\s+NULL\s+THEN\s+false/i.test(functionBody(sql, 'public_author_is_blocked')),
    'Without the guard clause the helper reads civic_spaces.blocks for every anonymous\n' +
      '          row — comparing NULL to every blocker_id, which is never true but is a seq scan\n' +
      '          per row, and makes the anon path depend on a table it has no business touching.',
  )
}

// ── 49–54: Phase 18-04 — one mapping from why-you-cannot-write to what it says ──
//
// 🔴 The mapping lives in writeAccess.ts, not in the component, for the reason D-21's
// seam comment gives about whyNoWrite itself: a rule kept in a component is a rule no
// check can reach. These assertions run the SHIPPED function.
//
// 🔴 D-36: the sentence names the RULE, not the remedy. It does not say "Sign in" and
// the control does not open a login form — the explainer comes after the attempt
// (D-37). An assertion that only checked "some sentence exists" would pass on the
// copy this phase exists to replace, so 49 and 50 pin Chris's exact strings.
//
// 🔴 D-36 HAS TWO HALVES SINCE 2026-12-14, one per surface, and so does its pin. The
// thread half is his 2026-11 wording untouched; the feed half is its counterpart,
// because the feed composes POSTS. ONE pin on ONE surface is how the other drifts
// unseen — which is exactly what happened to the fallback sentence, inline in JSX
// where no check could reach it. Both are spelled out here, verbatim, and neither is
// derived from the other by substitution.

check(
  '49a',
  "signed-out, THREAD: the sentence is Chris's 2026-11 wording, verbatim",
  replyClosedCopy('signed-out', 'thread').sentence === 'Replying is open to Connected accounts.',
  `got ${JSON.stringify(replyClosedCopy('signed-out', 'thread').sentence)} — D-36 fixed this string.\n` +
    `          It names who may speak here. It does not name what the reader should do.`,
)

check(
  '49b',
  'signed-out, FEED: the same rule, naming the action the feed actually offers',
  replyClosedCopy('signed-out', 'feed').sentence === 'Posting is open to Connected accounts.',
  `got ${JSON.stringify(replyClosedCopy('signed-out', 'feed').sentence)}\n` +
    `          🔴 The control beside this sentence is labelled "Post". This is the most-reached\n` +
    `          gated state in the app — every anonymous visitor to every public slice since\n` +
    `          2026-11-02 — and it said "Replying" until 2026-12-14.`,
)

{
  // 🔴 The three that NAME AN ACTION must differ between surfaces, and the assertion
  // is per-reason rather than "some sentence differs": a single shared helper makes
  // it very easy to wire two of three and leave the third, and a totalled check would
  // stay green on that. `no-slice` is checked the OTHER way round by 49d.
  const ACTION_NAMING = ['signed-out', 'other-place', 'sibling-shard']
  const same = ACTION_NAMING.filter(
    (r) => replyClosedCopy(r, 'feed').sentence === replyClosedCopy(r, 'thread').sentence,
  )
  check(
    '49c',
    'every action-naming reason says something DIFFERENT on the feed than in a thread',
    same.length === 0,
    `identical on both surfaces: ${same.join(', ')}\n` +
      `          Each of these names an action. The feed composes posts; a thread composes\n` +
      `          replies. A reason that reads the same on both has been left behind.`,
  )

  // 🔴 The mirror image, and it is not symmetry for its own sake. 'no-slice' names no
  // action — "There is no civic space at this level for your address yet." is true word
  // for word on both. Splitting it would be two strings to hold in step for no
  // reader-visible gain, so a later pass "finishing the job" must go RED here.
  check(
    '49d',
    'no-slice names no action, so it is IDENTICAL on both surfaces — on purpose',
    replyClosedCopy('no-slice', 'feed').sentence === replyClosedCopy('no-slice', 'thread').sentence,
    `feed   → ${JSON.stringify(replyClosedCopy('no-slice', 'feed').sentence)}\n` +
      `          thread → ${JSON.stringify(replyClosedCopy('no-slice', 'thread').sentence)}\n` +
      `          If you split this one, you added a second string to maintain and changed\n` +
      `          nothing a reader can see. Revert it rather than pinning the new one.`,
  )

  // 🔴 The cheap way to build the feed half is `.replace(/[Rr]eplying/, 'Posting')`,
  // and it is the move check:place-resolve 46/47 exist to catch on the county join: a
  // normalisation that is right until the one case it is not. These two assertions
  // make the leak observable instead — no feed sentence may talk about replying, and
  // no thread sentence may talk about posting.
  const feedLeaks = ['signed-out', 'other-place', 'sibling-shard', 'no-slice'].filter((r) =>
    /repl(y|ies|ying)/i.test(replyClosedCopy(r, 'feed').sentence),
  )
  const threadLeaks = ['signed-out', 'other-place', 'sibling-shard', 'no-slice'].filter((r) =>
    /post(s|ing)?\b/i.test(replyClosedCopy(r, 'thread').sentence),
  )
  check(
    '49e',
    'no FEED sentence names replying, and no THREAD sentence names posting',
    feedLeaks.length === 0 && threadLeaks.length === 0,
    `feed sentences naming replying: ${feedLeaks.join(', ') || 'none'}\n` +
      `          thread sentences naming posting: ${threadLeaks.join(', ') || 'none'}\n` +
      `          This is the half 49c cannot see: 49c proves the two strings DIFFER, not that\n` +
      `          either one names the right action.`,
  )
}

{
  // 🔴 Run on BOTH surfaces. D-37's real subject — that neither half says "sign in" —
  // is surface-invariant, so checking one surface would leave the other free to
  // reintroduce the exact copy this phase replaced.
  //
  // 🔴 THE LABEL IS SPLIT TOO since 2026-12-14, one day after the sentence. It was held
  // single on the ground that it names the ACCOUNT rather than the keystroke — true of
  // "Connect an account", not of the three words after it. On the feed it left a button
  // offering to reply directly beneath a sentence about posting. Both halves are spelled
  // out here, and neither is derived from the other.
  const SIGNED_OUT_LABEL = {
    feed: 'Connect an account to post',
    thread: 'Connect an account to reply',
  }
  const bad = ['feed', 'thread'].filter((s) => {
    const c = replyClosedCopy('signed-out', s)
    return (
      c.action !== 'explainer' ||
      c.actionLabel !== SIGNED_OUT_LABEL[s] ||
      /sign in/i.test(c.sentence + c.actionLabel)
    )
  })
  check(
    50,
    'signed-out offers the EXPLAINER, with the exact label per surface, and never a login',
    bad.length === 0,
    `wrong on: ${bad.join(', ')}\n` +
      `          feed   → ${JSON.stringify(replyClosedCopy('signed-out', 'feed'))}\n` +
      `          thread → ${JSON.stringify(replyClosedCopy('signed-out', 'thread'))}\n` +
      `          🔴 D-37: the explainer is reached by pressing the door, never pushed. A direct\n` +
      `          jump to the accounts hub is the thing being replaced, so "sign in" must not\n` +
      `          appear in either string.`,
  )

  // 🔴 The label axis of 49c and 49d in one assertion, because only ONE label names an
  // action. 'signed-out' must differ between surfaces; the other two labels name no
  // action — "How civic spaces work", "Check the address on your account" — and are
  // true word for word on both, so splitting either is two strings to hold in step for
  // no reader-visible gain. 'sibling-shard' has no label at all and is not asked.
  const labelsDiffer = (r) => replyClosedCopy(r, 'feed').actionLabel !== replyClosedCopy(r, 'thread').actionLabel
  const wronglySame = labelsDiffer('signed-out') ? [] : ['signed-out']
  const wronglySplit = ['other-place', 'no-slice'].filter(labelsDiffer)
  check(
    '50b',
    'the one label that names an action is split; the two that name none stay single',
    wronglySame.length === 0 && wronglySplit.length === 0,
    `identical when it should differ: ${wronglySame.join(', ') || 'none'}\n` +
      `          split when it should not: ${wronglySplit.join(', ') || 'none'}\n` +
      `          signed-out/feed   → ${JSON.stringify(replyClosedCopy('signed-out', 'feed').actionLabel)}\n` +
      `          signed-out/thread → ${JSON.stringify(replyClosedCopy('signed-out', 'thread').actionLabel)}\n` +
      `          A label left behind contradicts the sentence above it on one of the two\n` +
      `          surfaces; a label split for symmetry adds a string nobody reads differently.`,
  )

  // 🔴 The label's half of 49e, and it is the half 50b cannot see: 50b proves the two
  // strings DIFFER, not that either names the right action. A `.replace()` over Chris's
  // words satisfies 50b and fails here.
  const ALL_REASONS = ['signed-out', 'other-place', 'sibling-shard', 'no-slice']
  const feedLabelLeaks = ALL_REASONS.filter((r) =>
    /repl(y|ies|ying)/i.test(replyClosedCopy(r, 'feed').actionLabel ?? ''),
  )
  const threadLabelLeaks = ALL_REASONS.filter((r) =>
    /post(s|ing)?\b/i.test(replyClosedCopy(r, 'thread').actionLabel ?? ''),
  )
  check(
    '50c',
    'no FEED label names replying, and no THREAD label names posting',
    feedLabelLeaks.length === 0 && threadLabelLeaks.length === 0,
    `feed labels naming replying: ${feedLabelLeaks.join(', ') || 'none'}\n` +
      `          thread labels naming posting: ${threadLabelLeaks.join(', ') || 'none'}\n` +
      `          The button sits directly beneath the sentence. A label naming the other\n` +
      `          surface's action is the contradiction this split exists to remove.`,
  )
}

/**
 * 🔴 D-04, and the plan got the MECHANISM wrong — worth writing down because the
 * wrong version is the intuitive one.
 *
 * 18-04-PLAN.md says an Inform account "reaches 'signed-out' by construction (D-04)"
 * and asserts its copy equals the signed-out copy. It does not and must not:
 * `whyNoWrite` returns 'signed-out' only for `!isAuthenticated`, and an Inform
 * account IS authenticated. It holds no slices, so it lands in 'other-place' (or
 * 'no-slice' where there is no row) — exactly as `whyNoWrite`'s own comment says it
 * will: *"including an Inform account's, which holds no slices and so would fail
 * below anyway. First because the remedy differs."*
 *
 * The remedy really does differ: telling someone who is already signed in to sign in
 * is the failure D-37 is about. So the copy SHOULD differ from the anonymous one.
 *
 * What D-04 actually guarantees here is narrower and is what this asserts: the
 * mapping has no tier term, so an Inform account and a Connected non-member standing
 * in the same place get the SAME sentence. Nothing on this surface can tell them
 * apart, which is the property that keeps a tier badge from ever appearing (D-33).
 */
{
  // 🔴 On BOTH surfaces. D-04 is a claim about what the two viewers are TOLD, and
  // since 2026-12-14 that depends on the surface as well as the reason. Checking one
  // surface would let a tier term creep into the other half of a sentence pair.
  const differs = []
  for (const s of ['feed', 'thread']) {
    const copy = (viewer, row) => JSON.stringify(replyClosedCopy(whyNoWrite(ctx(viewer, row)), s))
    if (copy(informAccount, cityBRow) !== copy(memberOfCityA, cityBRow)) differs.push(`${s}/row`)
    if (copy(informAccount, cityBNoRow) !== copy(unincorporatedMember, cityBNoRow)) differs.push(`${s}/no-row`)
  }
  check(
    51,
    '🔴 D-04: at the same place, an Inform account and a Connected non-member get identical copy',
    differs.length === 0,
    `differing: ${differs.join(', ')}\n` +
      `          inform@cityB   → ${JSON.stringify(replyClosedCopy(whyNoWrite(ctx(informAccount, cityBRow)), 'feed'))}\n` +
      `          member@cityB   → ${JSON.stringify(replyClosedCopy(whyNoWrite(ctx(memberOfCityA, cityBRow)), 'feed'))}\n` +
      `          Both rows are checked — one where a slices row exists and one where it does not —\n` +
      `          because the two take different branches of whyNoWrite and only one of them is\n` +
      `          'other-place'. A difference here means a tier term crept into the mapping.`,
  )
}

check(
  '51b',
  'an Inform account does NOT take the signed-out branch (the plan said it did)',
  whyNoWrite(ctx(informAccount, cityAShard1)) !== 'signed-out' &&
    whyNoWrite(ctx(signedOut, cityAShard1)) === 'signed-out',
  `inform → ${whyNoWrite(ctx(informAccount, cityAShard1))}, anon → ${whyNoWrite(ctx(signedOut, cityAShard1))}\n` +
    `          If this ever goes red, an Inform account is being offered "sign in" while already\n` +
    `          signed in — and whyNoWrite has grown an isAuthenticated bug, not a tier term.`,
)

{
  /**
   * 🔴 EVERY viewer who reaches 'other-place' is signed in — `whyNoWrite` returns
   * 'signed-out' first for `!isAuthenticated`. So nothing in this copy may tell them
   * to get an account, in EITHER half.
   *
   * The first version of this assertion checked only `sentence`, and the non-answer
   * simply moved into `actionLabel` ("Connect an account to reply"), which is what a
   * Connected member visiting another city was shown. Both halves are checked now.
   *
   * It also must not claim the reader does not live here: an Inform account lands in
   * 'other-place' in the city it DOES live in, so "belongs to the people who live
   * under this government" names a rule it satisfies and is still refused by.
   */
  // 🔴 Both surfaces: this rule is about what a signed-in reader is told, and both
  // halves of the pair are shown to the same two populations.
  const bad52 = ['feed', 'thread'].filter((s) => {
    const cc = replyClosedCopy('other-place', s)
    const b = `${cc.sentence} ${cc.actionLabel ?? ''}`
    return /connect(ed)?\s+(an\s+)?account/i.test(b) || /sign\s*in/i.test(b) || /live/i.test(cc.sentence)
  })
  const c = replyClosedCopy('other-place', 'feed')
  check(
    52,
    'other-place tells a SIGNED-IN reader neither to get an account nor that they do not live here',
    bad52.length === 0,
    `wrong on: ${bad52.join(', ')}\n` +
      `          sentence=${JSON.stringify(c.sentence)}\n          label=${JSON.stringify(c.actionLabel)}\n` +
      `          Both populations that reach this reason are already authenticated: a Connected\n` +
      `          member of elsewhere, and an Inform account anywhere — including its own city.\n` +
      `          Membership of the space is the one rule true of both, and the one the code applies.`,
  )
}

check(
  53,
  'sibling-shard is its own sentence, not other-place\'s — on both surfaces',
  ['feed', 'thread'].every(
    (s) =>
      replyClosedCopy('sibling-shard', s).sentence !== replyClosedCopy('other-place', s).sentence &&
      replyClosedCopy('sibling-shard', s).action === null,
  ),
  `sibling/feed → ${JSON.stringify(replyClosedCopy('sibling-shard', 'feed'))}\n` +
    `          other/feed   → ${JSON.stringify(replyClosedCopy('other-place', 'feed'))}\n` +
    `          sibling/thr  → ${JSON.stringify(replyClosedCopy('sibling-shard', 'thread'))}\n` +
    `          other/thr    → ${JSON.stringify(replyClosedCopy('other-place', 'thread'))}\n` +
    `          A sibling shard is the same jurisdiction, so neither the explainer nor the\n` +
    `          accounts app is any use: the viewer already has everything they need and is\n` +
    `          simply in the wrong room. Offering a remedy would be a lie about the cause.`,
)

check(
  54,
  'no-slice routes to the ACCOUNTS APP, not the explainer',
  ['feed', 'thread'].every(
    (s) => replyClosedCopy('no-slice', s).action === 'accounts-app' && !!replyClosedCopy('no-slice', s).actionLabel,
  ),
  `got ${JSON.stringify(replyClosedCopy('no-slice', 'feed'))}\n` +
    `          🔴 This viewer HAS a Connected account — explaining the tiers to them is the\n` +
    `          one case where the explainer is actively wrong. Their address resolves to no\n` +
    `          space at this level, and the only place that can change is the accounts app.`,
)

{
  // 🔴 Total over every reason, so a fifth NoWriteReason cannot be added and silently
  // fall through to an empty sentence. The TS side is exhaustive with no `default`;
  // this is the half that survives type erasure.
  // 🔴 Over every reason × SURFACE since 2026-12-14. The surface is a second axis of
  // this mapping, so a totalled check that walked only one of them would leave half
  // the table unasserted — and the half it skipped would be the half nobody reads.
  const ALL = ['signed-out', 'other-place', 'sibling-shard', 'no-slice']
  const bad = ALL.flatMap((r) => ['feed', 'thread'].map((s) => [r, s])).filter(([r, s]) => {
    const c = replyClosedCopy(r, s)
    return !c || typeof c.sentence !== 'string' || c.sentence.trim().length < 10 ||
      !(c.action === null || c.action === 'explainer' || c.action === 'accounts-app') ||
      (c.action !== null && !c.actionLabel)
  }).map(([r, s]) => `${r}/${s}`)
  check(
    55,
    'every NoWriteReason maps to a real sentence, a valid action, and a label when it acts',
    bad.length === 0,
    `incomplete for: ${bad.join(', ')} — an action with no label renders a nameless button,\n` +
      `          which check:explore-rooms goal 6 reads as a dead end.`,
  )
}

// ── 56–59: offersReturnToOwnSpaces ───────────────────────────────────────────
//
// 🔴 These exist because a D-04 violation shipped and NOTHING here went red.
// The control "Back to my spaces" was gated on the REASON alone, which excludes
// a signed-out visitor — the intent — and does NOT exclude an Inform account,
// because `whyNoWrite` puts it in 'other-place' by construction (row 8 of TABLE,
// the same reason rows 3 and 4 produce for a member visiting another city). So
// the one viewer D-04 says to treat as anonymous was the one offered a control
// named after spaces it has not got, which on click dropped it on the welcome
// screen. whyNoWrite was never wrong; what the answer was handed to was.
//
// The loop runs the SAME TABLE the reason assertions run, and derives
// hasOwnSpaces from each viewer's real ownedSliceIds rather than a literal, so
// it cannot pass on a hand-picked fixture.

{
  const RETURN_TABLE = [
    [1, false, 'a member in their own shard — no notice at all, so nothing to offer'],
    [2, true, 'a member in a sibling shard — the control it was written for'],
    [3, true, 'a member visiting another city that has a row'],
    [4, true, 'a member visiting another city with no row'],
    [5, false, "no-slice: they hold spaces, but not one here, and 'Back' is not the remedy"],
    [6, false, 'signed-out, nothing on screen'],
    [7, false, 'signed-out, a real row'],
    [8, false, '🔴 THE REGRESSION: Inform shares row 3/4 reason and has NO spaces'],
    [10, false, 'a placeless type, their own row'],
    [11, true, 'a placeless type, a sibling row'],
  ]
  const expected = new Map(RETURN_TABLE.map(([n, v]) => [n, v]))
  const wrong = []
  for (const [n, viewer, viewed] of TABLE) {
    const reason = whyNoWrite(ctx(viewer, viewed))
    const hasOwnSpaces = viewer.ownedSliceIds.size > 0
    const got = offersReturnToOwnSpaces(reason, hasOwnSpaces)
    if (got !== expected.get(n)) {
      wrong.push(`${n} (${viewer.label}, reason ${reason === null ? 'null' : `'${reason}'`}, hasOwnSpaces=${hasOwnSpaces}) → ${got}, want ${expected.get(n)}`)
    }
  }
  check(56, 'offersReturnToOwnSpaces over every viewer × slice in TABLE', wrong.length === 0, wrong.join('; '))

  // The discrimination itself, stated on its own so a failure names the bug.
  check(
    57,
    "D-04: the SAME reason answers differently for a viewer with no spaces — 'other-place' offers the control to a member and withholds it from Inform",
    offersReturnToOwnSpaces('other-place', true) === true &&
      offersReturnToOwnSpaces('other-place', false) === false,
    'the reason alone is deciding it again — an Inform account is being offered spaces it has not got',
  )

  // No reason may offer the control to someone with nothing to return to.
  const leaks = ['signed-out', 'no-slice', 'other-place', 'sibling-shard', null]
    .filter((r) => offersReturnToOwnSpaces(r, false))
  check(58, 'no reason whatsoever offers the control when hasOwnSpaces is false', leaks.length === 0,
    `offered for: ${leaks.join(', ')}`)

  // 🔴 ReadOnlyNotice does NOT call this predicate. Its control is confined to its
  // `reason === 'sibling-shard'` branch, and that is only safe while sibling-shard
  // cannot be reached without membership. Assert the invariant it leans on, so a
  // change to whyNoWrite lands here rather than in production.
  const siblingWithoutSpaces = TABLE.filter(([, viewer, viewed]) =>
    whyNoWrite(ctx(viewer, viewed)) === 'sibling-shard' && viewer.ownedSliceIds.size === 0)
  check(
    59,
    "ReadOnlyNotice's structural gate holds: 'sibling-shard' is unreachable without membership",
    siblingWithoutSpaces.length === 0,
    `rows ${siblingWithoutSpaces.map(([n]) => n).join(', ')} reach sibling-shard with no spaces — ` +
      'ReadOnlyNotice would offer "Switch back" to someone with nowhere to go. Give it the predicate.',
  )
}

// ── 60–63: SPLITTABLE_SLICE_TYPES ────────────────────────────────────────────
//
// Which slice types divide when they fill (design §4.2). Volunteer does not: it
// is not a place. It is role-gated through assignVolunteerIfEligible, membership
// is revocable when the role goes away, and its population is bounded by who
// holds the role — so there is no small town there to protect.

{
  check(60, 'the five splittable types are exactly city, county, state, federal, unified',
    [...SPLITTABLE_SLICE_TYPES].sort().join(',') === 'city,county,federal,state,unified',
    `got: ${[...SPLITTABLE_SLICE_TYPES].sort().join(',')}`)

  check(61, 'volunteer does not split', !isSplittableSliceType('volunteer'),
    'volunteer is role-gated and revocable — splitting it would divide a role, not a place')

  check(62, 'a type added to the DB constraint but not to this list does not split',
    !isSplittableSliceType('school-board'),
    'the list is an allowlist; a denylist would split the next private type silently')

  // 🔴 The one most likely to be deleted as pedantic, and the only one that
  // catches the shortcut it exists for.
  //
  // SPLITTABLE_SLICE_TYPES and PUBLIC_SLICE_TYPES hold the same five strings
  // today. They are not the same rule: one is a CAPACITY decision, the other a
  // DISCLOSURE allowlist (D-28). Writing `export const SPLITTABLE_SLICE_TYPES =
  // PUBLIC_SLICE_TYPES` would pass 60–62 and quietly tie them together, so that
  // a future private slice type could not be split without being published, nor
  // published without being split. Equal contents, separate identity.
  check(63, 'the split list and the public list are SEPARATE constants, not aliases',
    SPLITTABLE_SLICE_TYPES !== PUBLIC_SLICE_TYPES,
    'one is assigned from the other — a capacity rule and a disclosure rule must not share an object')
}

// ── 64–77: the DATABASE's refusal ────────────────────────────────────────────
//
// The suspension gate (20261213000000) refuses a suspended member's writes on the
// strength of connect.connected_profiles.account_standing — which IS the suspension.
// Our civic_spaces mirror, the one `is_suspended` is generated from and the one every
// client gate reads, is written afterwards in a try/catch that never rethrows. So the
// client gate can be wide open on a member the database refuses, and `42501` is the
// only signal that reaches us.
//
// 🔴 These run the SHIPPED writeErrors.ts and writeRefusal.ts, same rule as the rest
// of this file. What they CANNOT do is produce a real suspension: `is_suspended` is
// false for every row in production and the gate's input is another team's table. This
// section covers the error path and says so; it is not evidence about an end-to-end
// suspension, and nothing in this repo is.

{
  const rlsRefusal = { code: '42501', message: 'new row violates row-level security policy for table "posts"' }
  const grantRefusal = { code: '42501', message: 'permission denied for table posts' }
  const expiredToken = { code: '42501', message: 'permission denied for table posts', status: 401 }
  const otherPgError = { code: '23505', message: 'duplicate key value violates unique constraint' }

  check(64, 'an RLS refusal (42501) is a write refusal', isWriteRefusal(rlsRefusal))

  // 🔴 Both flavours of 42501 count. The message text separates RLS from a missing
  // grant; neither separates a suspended account from a membership that moved, which
  // is the distinction the UI would need and cannot have. Keying on `code` alone is
  // the honest reading — see writeErrors.ts.
  check(65, 'a missing-grant refusal (42501) counts too', isWriteRefusal(grantRefusal))

  // 🔴 "We do not know who you are" is not "you may not write here". Its remedy is
  // re-authentication, which refreshingFetch already attempts, and latching a surface
  // read-only over an expired token would strand a member who only had to sign in.
  check(66, 'a 401 is NOT a refusal, even carrying 42501', !isWriteRefusal(expiredToken))

  check(67, 'another Postgres error is not a refusal', !isWriteRefusal(otherPgError))
  check(68, 'the local test account is not a refusal', !isWriteRefusal(new TestAccountWriteError()))
  check(69, 'a dead network is not a refusal', !isWriteRefusal(new TypeError('Failed to fetch')))
  check(70, 'null is not a refusal', !isWriteRefusal(null) && !isWriteRefusal(undefined))

  // RLS does not flap: the second attempt is refused exactly like the first, so the
  // composer must stop offering "Try again".
  check(71, 'a refused write is not retryable', !canRetryWrite(rlsRefusal))
  check(72, 'an ordinary server error still is', canRetryWrite(otherPgError))

  // 🔴 The copy decision, 2026-12-13: the generic read-only notice, NOT a distinct
  // suspended state. mod_action already raises one 'forbidden' for both the roster
  // check and the standing check rather than disclosing which failed; a message that
  // named suspension would undo that at a different layer — and it would be a guess,
  // since the member whose membership moved gets the identical error.
  check(73, 'the refusal message names no cause and gives no false remedy',
    !/suspend|sign in|signing in/i.test(writeErrorMessage(rlsRefusal)),
    `got: ${writeErrorMessage(rlsRefusal)}`)
  check(74, 'an expired token still gets the sign-in advice',
    /sign/i.test(writeErrorMessage(expiredToken)),
    `got: ${writeErrorMessage(expiredToken)}`)

  // ── writeGate: the refusal shuts the door and may not label it ──────────────
  //
  // 🔴 75 is the whole behaviour. A member in their OWN shard has no reason — the
  // door is open — and a refusal has to shut it while leaving `reason` null, which is
  // the sentence-less branch of ReplyClosedNotice ("Replying is not available here.",
  // no control). Give the refusal a reason of its own and this goes red.
  const open = writeGate(null, false)
  const refused = writeGate(null, true)
  check(75, 'a refusal gates a surface that had no reason, and names nothing',
    open.isViewOnly === false && refused.isViewOnly === true && refused.reason === null,
    `open=${JSON.stringify(open)} refused=${JSON.stringify(refused)}`)

  // A specific reason is more useful than the generic one and survives untouched.
  check(76, 'an existing reason survives a refusal',
    writeGate('sibling-shard', true).reason === 'sibling-shard' &&
    writeGate('sibling-shard', true).isViewOnly === true)

  // 🔴 The refusal only ever ADDS gating. It can never open a door whyNoWrite shut.
  check(77, 'no refusal can clear a reason',
    writeGate('signed-out', false).isViewOnly === true &&
    writeGate('signed-out', true).isViewOnly === true)

  // ── 77a–77d: suspension is the THIRD input, and names nothing either ───────
  //
  // 🔴 77a is to suspension what 75 is to the refusal, and it is the assertion that
  // would have caught the thing this block was added for: `is_suspended` used to be
  // read at three call sites that each did something DIFFERENT with it — a toast
  // naming suspension, a `disabled` FAB, and a silently missing "Write a reply" —
  // so the same member met a distinct suspended state when the mirror had landed
  // and the generic notice when it had not. None of that was reachable from here,
  // because none of it was in this module. It is one input now.
  const suspended = writeGate(null, false, true)
  check('77a', 'suspension gates a surface that had no reason, and names nothing',
    suspended.isViewOnly === true && suspended.reason === null,
    `suspended=${JSON.stringify(suspended)}\n` +
      '          🔴 If `reason` is anything but null, the DOM attribute and the sentence both\n' +
      '          start claiming WHY — which this app cannot support: mod_action raises one\n' +
      "          'forbidden' for the roster check and the standing check alike.")

  // 🔴 A REASON-PASSTHROUGH ASSERTION ONLY, and it cannot be anything else — which
  // is worth stating because it looks like a gating test and is not. Any case with
  // a non-null reason is already gated by `reason !== null`, so dropping the whole
  // `|| isSuspended` term leaves this GREEN. Measured, not reasoned: the mutation
  // run on 2026-12-13 turned 77a and 77d red and this one stayed green. 77a is the
  // assertion that catches the term going missing; this one catches suspension
  // OVERWRITING a more useful reason with null.
  check('77b', 'an existing reason survives suspension — passthrough, not gating',
    writeGate('sibling-shard', false, true).reason === 'sibling-shard' &&
    writeGate('sibling-shard', false, true).isViewOnly === true)

  // 🔴 The DEFAULT is false, and that is load-bearing: writeGate is called from three
  // places in AppShell and a caller that forgets the argument must fail OPEN on
  // suspension rather than gate every member. The caller that forgets is the bug;
  // a default of true would hide it behind a product-wide outage.
  check('77c', 'omitting the suspension argument leaves the gate exactly as it was',
    writeGate(null, false).isViewOnly === false &&
    writeGate(null, true).isViewOnly === true,
    `omitted/open=${JSON.stringify(writeGate(null, false))} omitted/refused=${JSON.stringify(writeGate(null, true))}`)

  // The two inputs are complementary, never substitutes: either one alone shuts it.
  check('77d', 'refusal and suspension each shut the door on their own',
    writeGate(null, true, false).isViewOnly === true &&
    writeGate(null, false, true).isViewOnly === true &&
    writeGate(null, true, true).isViewOnly === true)
}

// ── 77e–77g: the closed door names the action, per surface ───────────────────
//
// 🔴 The generic sentence is reached whenever the door is shut and `reason` is null
// — a refusal, and now a suspension — so it is the sentence a gated member is MOST
// likely to meet. It said "Replying is not available here." on the feed, where the
// action is posting. It was inline in ReplyClosedNotice's JSX, which is exactly why
// nothing here could see it; being checkable is the point of moving it.
{
  check('77e', 'the feed names POSTING, the thread names REPLYING',
    replyClosedFallbackSentence('feed') === 'Posting is not available here.' &&
    replyClosedFallbackSentence('thread') === 'Replying is not available here.',
    `feed=${JSON.stringify(replyClosedFallbackSentence('feed'))} ` +
      `thread=${JSON.stringify(replyClosedFallbackSentence('thread'))}`)

  check('77f', 'the two surfaces do not share one sentence',
    replyClosedFallbackSentence('feed') !== replyClosedFallbackSentence('thread'))

  // 🔴 It may not grow a remedy or a cause. This is the branch that exists BECAUSE
  // nothing may be claimed about why, so a sentence mentioning suspension, an
  // account or signing in would be a guess rendered as fact.
  check('77g', 'neither sentence names a cause or a remedy',
    ['feed', 'thread'].every((s) => {
      const t = replyClosedFallbackSentence(s)
      return !/suspend|account|sign in|member|address/i.test(t)
    }),
    `feed=${JSON.stringify(replyClosedFallbackSentence('feed'))} ` +
      `thread=${JSON.stringify(replyClosedFallbackSentence('thread'))}`)
}

// ── 78–81: the latch ─────────────────────────────────────────────────────────
//
// 🔴 It is remembered, not merely reported. A composer that shows an error and stays
// open invites a second press of Post that the database has already answered.

{
  resetWriteRefused()
  check(78, 'nothing is refused to begin with', isWriteRefused() === false)

  check(79, 'a non-refusal leaves the latch alone',
    noteWriteError({ code: '23505' }) === false && isWriteRefused() === false)

  check(80, 'a 42501 sets it', noteWriteError({ code: '42501' }) === true && isWriteRefused() === true)

  // 🔴 Nothing in the product clears it, and above all not a later is_suspended:false
  // — the mirror's unreliability is why the latch exists, so it must not be allowed to
  // un-gate what the database gated. A reload is the only remedy, which is the right
  // ceremony for "this page's picture of your standing is stale". resetWriteRefused is
  // wired to no control; it is here so this file can run more than once in a process.
  check(81, 'a later ordinary error does not clear it',
    noteWriteError({ code: '23505' }) === false && isWriteRefused() === true)

  resetWriteRefused()
}

// ── 82–86: suspension is also a VISIBILITY question, and the answer is a SPLIT ─
//
// 64–81 above are about what a suspended member may WRITE. This is what other members
// may SEE of them, which accounts note 13 §2 found was nothing at all: suspension
// stopped them posting and left them in the add-a-friend search, so the people who
// reported someone could still find and add them.
//
// 🔴 The fix is a SPLIT and not a filter, which is the whole reason it needs pinning.
// Our client reads connected_profiles for two different purposes:
//
//   DISCOVERY   "can I add this person" — member search, member directory. A suspended
//               member is HIDDEN. This is the gap note 13 found.
//   ATTRIBUTION "whose post is this" — the feeds and the thread. A suspended member is
//               SHOWN, because suspension is not deletion: their posts stay in the feed,
//               and dropping the join takes their NAME off their own past posts while
//               leaving the words there. On a public slice that is visible to people with
//               no account. An unattributed post is a worse artefact than the one we are
//               fixing, which is why this must never be pushed down into a view or an RLS
//               policy either: a row-level hide cannot tell the two purposes apart.
//
// 🔴 WHERE the discovery filter runs moved on 2026-12-16 (audit D4-06, ev-accounts CA_0749 /
// CA_0750). A signed-in member may now read only five columns of this table — user_id,
// display_name, avatar_url, tier, created_at — and Postgres needs read permission on a
// column to FILTER on it, not only to return it. So a client-side
// `.not('is_suspended', 'is', true)` would fail every discovery request with 42501. Discovery
// now goes through the RPC `discoverable_members`, which filters on the server; attribution
// still reads the table directly. The split is unchanged — only the mechanism of the hide is.
// (The RPC's own filter is pinned by CA_0749's post-verify, against planted rows, in
// ev-accounts: this guard cannot see SQL that lives in another repo.)
//
// So the danger is in BOTH directions, and 83 and 84 are not the same assertion twice.
// 83 fails if a discovery read stops going through the RPC (the original gap returns, or the
// request 42501s). 84 fails if a later pass "finishes the job" by sending the feeds through
// it — the tidier-looking change, and the one that breaks attribution in public.
//
// 82 is the one that matters most over time: the readers are ENUMERATED from src/hooks
// and every one must be classified below. A hand list of files to check is a denylist in
// disguise (3b's lesson in check-anon-read), and it is silent about the hook added next
// year. 🔴 Accounts note 14 §2 enumerated this surface BY HAND as "seven reads" and missed
// useThread's two — the file that renders a thread's author. That is exactly the miss 82
// exists to make impossible.
{
  const HOOKS = new URL('../src/hooks/', import.meta.url)
  const READ = /\.from\(\s*'connected_profiles'\s*\)/g
  const DISCOVER = /\.rpc\(\s*'discoverable_members'/g
  const FILTER = /\.not\(\s*'is_suspended'\s*,\s*'is'\s*,\s*true\s*\)/g

  // The classification. A file here and not on disk, or on disk and not here, is a FAIL.
  const ROLE = {
    'useMemberSearch.ts': 'discovery',
    'useMemberDirectory.ts': 'discovery',
    'useFeed.ts': 'attribution',
    'useBoostedFeed.ts': 'attribution',
    'useThread.ts': 'attribution',
    // Neither, and deliberately so. These are open product questions that accounts note 14
    // §3 explicitly did NOT treat note 13 as having decided, so they are not asserted in
    // either direction — only that they are known to exist.
    'useFriends.ts': 'undecided: two members already connected',
    'useProfileById.ts': 'undecided: a deep link to one profile',
    'useProfile.ts': 'exempt: the viewer reading THEMSELVES — writeGate\'s third input',
  }
  // 🔴 Per CALL, not per file. useMemberSearch asks the same question twice — a cross-slice
  // branch and a one-slice branch — and routing one of them leaves the gap open in the other.
  const DISCOVERY_CALLS = { 'useMemberSearch.ts': 2, 'useMemberDirectory.ts': 1 }

  const found = new Map()
  for (const name of readdirSync(HOOKS)) {
    if (!name.endsWith('.ts')) continue
    const src = readFileSync(new URL(name, HOOKS), 'utf8')
    const reads = (src.match(READ) ?? []).length
    const rpcs = (src.match(DISCOVER) ?? []).length
    if (reads === 0 && rpcs === 0) continue
    found.set(name, { reads, rpcs, filters: (src.match(FILTER) ?? []).length })
  }

  const unclassified = [...found.keys()].filter((f) => !(f in ROLE))
  const vanished = Object.keys(ROLE).filter((f) => !found.has(f))
  check(82, `every connected_profiles reader in src/hooks is classified discovery or attribution (${found.size} file(s) found by enumeration)`,
    found.size > 0 && unclassified.length === 0 && vanished.length === 0,
    `${unclassified.length ? `NOT CLASSIFIED: ${unclassified.join(', ')}\n          A new reader of this table has to answer one question before it ships: is it asking\n          "can I add them" (hide the suspended) or "whose post is this" (show them)? Add it to\n          ROLE in this file with the answer.\n          ` : ''}${vanished.length ? `CLASSIFIED BUT NOT FOUND: ${vanished.join(', ')} — renamed, moved, or the read was dropped. This assertion was going vacuous.\n          ` : ''}${found.size === 0 ? 'ZERO readers found: the enumeration or the regex is broken, and 83/84 below prove nothing.' : ''}`)

  const discovery = [...found].filter(([f]) => ROLE[f] === 'discovery')
  const attribution = [...found].filter(([f]) => ROLE[f] === 'attribution')

  const offRoute = discovery.filter(([f, v]) => v.reads !== 0 || v.rpcs !== DISCOVERY_CALLS[f])
  check(83, `every DISCOVERY read goes through discoverable_members, which hides suspended members (${discovery.reduce((n, [, v]) => n + v.rpcs, 0)} call(s) across ${discovery.length} file(s))`,
    discovery.length > 0 && offRoute.length === 0,
    discovery.length === 0
      ? 'no discovery reader was found at all — see 82; this assertion proved nothing.'
      : `${offRoute.map(([f, v]) => `${f}: ${v.rpcs} discoverable_members call(s) (want ${DISCOVERY_CALLS[f]}), ${v.reads} direct table read(s) (want 0)`).join('\n          ')}\n          A direct read here either shows suspended members again or, with a client-side\n          is_suspended filter, fails with 42501 since CA_0750. Every branch needs the RPC.`)

  const overFiltered = attribution.filter(([, v]) => v.filters > 0 || v.rpcs > 0)
  check(84, `no ATTRIBUTION read hides them (${attribution.reduce((n, [, v]) => n + v.reads, 0)} read(s) across ${attribution.length} file(s))`,
    attribution.length > 0 && overFiltered.length === 0,
    attribution.length === 0
      ? 'no attribution reader was found at all — see 82; this assertion proved nothing.'
      : `${overFiltered.map(([f, v]) => `${f}: ${v.filters} suspension filter(s), ${v.rpcs} discoverable_members call(s)`).join('\n          ')}\n          This takes a suspended member's NAME off their own past posts, which stay in the\n          feed because suspension is not deletion — in public, to readers with no account.\n          The words remain and the author disappears. Revert it: the split is deliberate.`)

  // 🔴 The pagination a filter would otherwise break, silently. useMemberDirectory pages
  // on slice_members and filters the profiles AFTERWARDS, so a full page of 50 memberships
  // can return 49 people — and "a short page is the last page" then stops the list at the
  // first suspended member in user_id order, hiding every member after them. Paginate on
  // what the paged query READ, never on what survived a filter applied after it.
  {
    const src = readFileSync(new URL('useMemberDirectory.ts', HOOKS), 'utf8')
    check(85, 'useMemberDirectory pages on what step 1 READ (lastPage.fetched), not on what survived the filter',
      /lastPage\.fetched\s*<\s*PAGE_LIMIT/.test(src) && !/lastPage\.length/.test(src),
      `fetched-rule ${/lastPage\.fetched\s*<\s*PAGE_LIMIT/.test(src)}, length-rule still present ${/lastPage\.length/.test(src)}\n          With the suspension filter in place, lastPage.length < PAGE_LIMIT ends the list early.`)
    check(86, 'CONTROL: the file this reads really is the directory hook (a renamed file would pass 85 on an empty string)',
      // A fresh, NON-GLOBAL regex: `.test` on a /g regex carries lastIndex between calls.
      /useInfiniteQuery/.test(src) && /\.rpc\(\s*'discoverable_members'/.test(src),
      'useMemberDirectory.ts no longer contains useInfiniteQuery and a discoverable_members call. 85 is asserting about the wrong file.')
  }

  // 87 — what CA_0750 refuses. A direct read of connected_profiles that selects or filters
  // account_standing, is_suspended, updated_at or ui_theme — or selects `*` — fails with
  // 42501 for every signed-in member, own row included. Nothing at build time sees that: the
  // client is untyped and the request is a string. So scan each direct read's chain.
  // The chain is the text from `.from('connected_profiles')` to the end of the statement
  // (the next blank line, `if (`, `return`, or `const `), with `//` comments removed.
  const REFUSED = /\b(account_standing|is_suspended|updated_at|ui_theme)\b|select\(\s*'\*'/
  function refusedReads(src) {
    const hits = []
    for (const m of src.matchAll(READ)) {
      const rest = src.slice(m.index)
      const end = rest.search(/\n\s*\n|\n\s*(if \(|return\b|const )/)
      const chain = (end === -1 ? rest : rest.slice(0, end)).replace(/\/\/[^\n]*/g, '')
      const bad = chain.match(REFUSED)
      if (bad) hits.push(bad[0])
    }
    return hits
  }
  // The control first: the scanner must fail on the shape it exists to catch, and on the
  // old useProfile line verbatim. A scanner that never matches would pass 87 forever.
  const planted = [
    ".from('connected_profiles')\n  .select('user_id, display_name, avatar_url, tier, is_suspended, account_standing')\n  .eq('user_id', id)",
    ".from('connected_profiles')\n  // a comment naming is_suspended is fine\n  .select('user_id')\n  .not('is_suspended', 'is', true)",
    ".from('connected_profiles').select('*')",
  ]
  const clean = ".from('connected_profiles')\n  // is_suspended named only in a comment\n  .select('user_id, display_name, avatar_url, tier, created_at')\n\nconst x = 'is_suspended'"
  const controlOk = planted.every((p) => refusedReads(p).length === 1) && refusedReads(clean).length === 0
  const offenders = []
  for (const name of readdirSync(new URL('../src/', import.meta.url), { recursive: true })) {
    if (!/\.(ts|tsx)$/.test(name)) continue
    const hits = refusedReads(readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8'))
    if (hits.length) offenders.push(`${name}: ${hits.join(', ')}`)
  }
  check(87, 'no direct connected_profiles read in src selects or filters a column CA_0750 refuses (account_standing, is_suspended, updated_at, ui_theme, *)',
    controlOk && offenders.length === 0,
    controlOk
      ? `${offenders.join('\n          ')}\n          Each of these is a 42501 for every signed-in member. Own standing comes from the\n          my_profile_standing RPC; another member's from nowhere.`
      : 'CONTROL FAILED: the scanner missed a planted refused read, or flagged a clean one. 87 proves nothing until it is fixed.')

  {
    const src = readFileSync(new URL('useProfile.ts', HOOKS), 'utf8')
    check(88, "useProfile reads the viewer's own standing through my_profile_standing (writeGate's third input)",
      /\.rpc\(\s*'my_profile_standing'\s*\)/.test(src) && /is_suspended:/.test(src),
      'useProfile.ts no longer calls my_profile_standing, or no longer sets is_suspended on the profile it returns.\n          AppShell reads viewerProfile.is_suspended; without it a suspended member meets the generic notice.')
  }
}

// ── 89–91: communities (Phase 20-01) ─────────────────────────────────────────
// A community is a row, not a slice type the UI knows the name of. Two things
// have to hold for that to be true on screen, and neither is visible to tsc:
// the tab key must be keyed on the community's ID (two communities may share a
// display name), and a stale `cs_active_tab` left over from the single hardcoded
// volunteer tab must NOT parse as a community.
{
  check(89, 'a community tab key round-trips, and is keyed on ID not name',
    parseCommunityTab(communityTabKey('abc-123')) === 'abc-123' &&
      communityTabKey('abc-123') !== communityTabKey('abc-124'),
    'Two communities sharing a display name must still be distinguishable.')

  check(90, 'a geo tab key is NOT read as a community',
    parseCommunityTab('city') === null && parseCommunityTab('volunteer') === null,
    'A stale cs_active_tab of "volunteer" must fall through to the default tab, not resolve.')

  check(91, "'community' is in neither the public nor the splittable list",
    !PUBLIC_SLICE_TYPES.includes('community') && !SPLITTABLE_SLICE_TYPES.includes('community'),
    'A community must never be anon-readable (D-28) and must never split.')
}

// 94–95 — a post in a community resolves to that COMMUNITY's tab.
//
// 🔴 94 is the one that bites. EV Volunteers' slice is still slice_type='volunteer'
// until A1, so it is both a community AND an entry in the type-keyed slices record.
// Resolving against the record first hands back the tab key 'volunteer', which names
// no tab any more: the shell sets activeTab to it, finds no panel and no community,
// and paints a banner over an empty column — and the stale-tab effect does NOT
// correct it, because onScreenSlices['volunteer'] is truthy. A notification, or the
// only URL the feed has, lands there.
//
// 95 is the other half: a 'community'-typed slice is in no record at all, so without
// this it falls through to the public path, which never answers for a private space.
{
  const EV_SLICE = 'slice-volunteer'
  const BA_SLICE = 'slice-braver-angels'
  const slicesRecord = {
    federal: { id: 'slice-federal' },
    // A1 has not run: the EV community's slice is still typed 'volunteer'.
    volunteer: { id: EV_SLICE },
  }
  const communities = [
    { id: 'ev-id', sliceId: EV_SLICE },
    { id: 'ba-id', sliceId: BA_SLICE },
  ]

  check(94, "a post in EV Volunteers resolves to its COMMUNITY tab, not 'volunteer'",
    resolveOwnTab(EV_SLICE, slicesRecord, communities) === communityTabKey('ev-id'),
    `got ${resolveOwnTab(EV_SLICE, slicesRecord, communities)}\n` +
      "          'volunteer' is not a tab key any more. A member who clicks a notification about a\n" +
      '          post in their own community would get a banner over an empty column.')

  check(95, 'a post in a community-typed slice resolves too, and a geographic post is unaffected',
    resolveOwnTab(BA_SLICE, slicesRecord, communities) === communityTabKey('ba-id') &&
      resolveOwnTab('slice-federal', slicesRecord, communities) === 'federal' &&
      resolveOwnTab('slice-nobody-holds', slicesRecord, communities) === null,
    'A community slice is in no type-keyed record, so without the community lookup it falls\n' +
      '          through to the public path — which never answers for a private space.')
}

// 92 — the rename, held where it can be held. "Volunteer team" was six hardcoded
// strings across AppShell, NavSidebar, SliceTabBar, useJurisdictionName, geoidToWiki
// and sliceCopy; a community's name is now a column, and the rename to "EV Volunteer
// Team" is a row value. A literal here is that bug coming back — and coming back
// quietly, since nothing else in the build can see a string.
//
// 🔴 THE NAME LIST IS DERIVED FROM THE MIGRATIONS, NOT REMEMBERED. Until
// 2026-12-30 it was two hand-written spellings of ONE community, while the
// assertion called itself "no community display name is hardcoded in src" - so
// a planted 'Braver Angels' literal PASSED it, measured on 2026-12-30. That is
// guard 99's two-filename allowlist again, and the 43 banners nobody noticed: a
// list someone has to remember goes stale silently, and a guard whose title
// outruns its reach is worse than no guard, because it is trusted.
//
// 🔴 WHAT IT STILL CANNOT SEE, AND THAT IS NOT CLOSEABLE HERE. Since 20-02 a
// super-admin creates communities from a form, so the set of real names is
// UNBOUNDED and lives only in the database. A guard with no DB access cannot
// assert "no string in src equals a communities.name". This covers every
// community the REPO SEEDS; beyond that the protection is a habit, not a check.
// ⛔ Do not "fix" that with a cleverer pattern. A regex that tried to tell a
// community name from any other capitalised string would fail on correct code
// and pass on the real thing - a denylist wearing a rule's clothes.
{
  const src = []
  for (const name of readdirSync(new URL('../src/', import.meta.url), { recursive: true })) {
    if (!/\.(ts|tsx)$/.test(name)) continue
    src.push([name, readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8')])
  }
  // Comments are stripped first: half the files here explain this very rule, and a
  // guard that cannot tell a rule from a violation teaches people to delete the rule.
  const stripComments = (text) =>
    text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
  // Not devMockData: its MOCK_COMMUNITIES fixture is the dev copy of the ROW, which is
  // where the name belongs. Everything else must read it.
  // Every name this repo SEEDS, read out of the migration that seeds it. The
  // shape is `INSERT INTO civic_spaces.communities (... name ...)` followed by a
  // SELECT whose SECOND string literal is the name (the first is the slug).
  const seeded = new Set()
  const migDir = new URL('../supabase/migrations/', import.meta.url)
  for (const file of readdirSync(migDir)) {
    if (!file.endsWith('.sql')) continue
    const sql = readFileSync(new URL(file, migDir), 'utf8')
    for (const m of sql.matchAll(
      /INSERT\s+INTO\s+civic_spaces\.communities[\s\S]{0,400}?SELECT\s+[A-Za-z_.]+\s*,\s*'[^']*'\s*,\s*'([^']+)'/gi,
    )) {
      seeded.add(m[1])
    }
  }
  // `Volunteer team` is the PRE-RENAME name. It appears in no migration as a
  // name - it only ever existed as the six hardcoded strings this guard was
  // written for - so it is named here, or the original bug stops being covered.
  seeded.add('Volunteer team')

  const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const NAME = new RegExp(
    '[' + String.fromCharCode(39, 34, 96) + '](' +
      [...seeded].map(escapeRe).join('|') +
    ')[' + String.fromCharCode(39, 34, 96) + ']',
  )
  const offenders = src
    .filter(([name]) => !/devMockData\.ts$/.test(name))
    .filter(([, text]) => NAME.test(stripComments(text)))
    .map(([name]) => name)

  // Two controls, because a scanner that matches nothing passes this forever: the
  // literal must be caught in code, and must NOT be caught in a comment about it.
  // 🔴 THREE controls now. The third is the one that matters: a derivation that
  // silently matched NOTHING would make this guard pass forever on an empty
  // alternation, which is exactly the vacuous-pass shape the old hand-written
  // list failed in. It asserts the migrations really did yield the two seeded
  // names, by name.
  const controlOk =
    NAME.test(stripComments("const x = { label: 'Volunteer team' }")) &&
    !NAME.test(stripComments("/* the 'EV Volunteer Team' rename */\n// was 'Volunteer team'\n")) &&
    seeded.has('EV Volunteer Team') &&
    seeded.has('Braver Angels')

  check(92, `no SEEDED community display name is hardcoded in src (${seeded.size} derived from migrations; names created through the form are not knowable here)`,
    controlOk && offenders.length === 0,
    controlOk
      ? `${offenders.join(', ')}\n          A community's name is a column. A literal here is the rename bug returning.`
      : !seeded.has('Braver Angels') || !seeded.has('EV Volunteer Team')
      ? `the migration scan yielded ${seeded.size} name(s) and is missing a known one: ${[...seeded].join(', ')}.\n`
        + `          The seed SQL changed shape, so this guard is matching against a short list and passing vacuously.`
      : 'CONTROL FAILED: the scanner no longer catches a planted literal, or now catches a comment. 92 proves nothing until it is fixed.')
}

// 93 — C10, the stranded community-only member. The slices RECORD is keyed by slice
// type, and `hasAnySlices` (AppShell) is `Object.keys(slices).length > 0`, which is
// what decides whether /assign is ever called. A community left in that record makes
// an unplaced member read as placed: no federal row, no unified row, and
// <LocationPrompt /> forever, with their community behind it. Three rows, because the
// control is the half that matters — a `buildSliceRecord` that dropped EVERYTHING
// would pass the first two.
{
  const communityOnly = buildSliceRecord([
    { id: 's1', slice_type: 'community', geoid: 'BRAVER_ANGELS', current_member_count: 1, sibling_index: 1 },
  ])
  const twoCommunities = buildSliceRecord([
    { id: 's1', slice_type: 'community', geoid: 'BRAVER_ANGELS', current_member_count: 1, sibling_index: 1 },
    { id: 's2', slice_type: 'community', geoid: 'PTA_ROOM_4', current_member_count: 9, sibling_index: 1 },
  ])
  const placed = buildSliceRecord([
    { id: 's1', slice_type: 'community', geoid: 'BRAVER_ANGELS', current_member_count: 1, sibling_index: 1 },
    { id: 's2', slice_type: 'federal', geoid: 'US', current_member_count: 6, sibling_index: 1 },
  ])

  check(93, 'a community-only member still reads as unplaced, so /assign fires (C10)',
    Object.keys(communityOnly.slices).length === 0 &&
      communityOnly.hasJurisdiction === false &&
      Object.keys(twoCommunities.slices).length === 0 &&
      Object.keys(placed.slices).length === 1 &&
      placed.hasJurisdiction === true &&
      // 🔴 And they are still REACHABLE. `slicesById` is the only route from a
      // community to its slice, so dropping them from the record has to mean moving
      // them, not losing them: both communities are here, keyed by id, beside the
      // geographic row. Without this clause a regression that dropped communities
      // from `slicesById` would pass every guard while the feed silently stopped
      // rendering for every community.
      Object.keys(twoCommunities.slicesById).length === 2 &&
      twoCommunities.slicesById['s2']?.sliceType === 'community' &&
      Object.keys(placed.slicesById).length === 2,
    'buildSliceRecord is either keeping communities in the type-keyed record (C10: the member is stranded\n' +
      '          on LocationPrompt, and the second community vanishes into the first\'s slot) or dropping\n' +
      '          geographic slices too (the control row).')
}

// 96 — C14 of the consoles spec. The moderation vocabulary is DATA, not a CHECK
// constraint mirrored by hand in TypeScript. `CATEGORY_OPTIONS` was a literal array
// in ModeratorQueue.tsx standing opposite a CHECK in 20260328200000; adding a
// category meant a migration, a deploy, and two copies that could drift silently.
// The literal coming back is that drift returning, and nothing else in the build
// can see a string.
{
  const strip = (text) =>
    text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
  const modQueueSrc = readFileSync(
    new URL('../src/components/ModeratorQueue.tsx', import.meta.url), 'utf8')
  const LITERAL = /const\s+CATEGORY_OPTIONS\s*(?::|=)/

  // Two controls, 92's pattern: the scanner must catch a planted literal and must
  // NOT catch the same words inside a comment about the rule.
  const controlOk =
    LITERAL.test(strip("const CATEGORY_OPTIONS: { value: string }[] = []")) &&
    !LITERAL.test(strip("// const CATEGORY_OPTIONS: was a literal until 2026-12-29\n"))

  // 🔴 AND THE TYPE UNION IS A THIRD COPY. Moving the vocabulary out of the CHECK
  //    constraint and out of CATEGORY_OPTIONS still left
  //    `type FlagCategory = 'spam' | 'harassment' | ...` in src/types/database.ts,
  //    hand-maintained, consumed by Flag.category and ModQueueItem.flag_categories.
  //    Seed a fifth reason, let a member file a flag under it, and flag_categories
  //    is typed as something it is not -- with no compile error, because the value
  //    arrives through a cast of `data`. C14's claim is ONE copy; a union of the
  //    reason keys makes it two.
  const typesSrc = strip(readFileSync(
    new URL('../src/types/database.ts', import.meta.url), 'utf8'))
  const KEY_UNION = /=\s*'spam'\s*\|\s*'harassment'/

  check(96, 'the moderation vocabulary has ONE copy: not a literal array, not a type union',
    controlOk &&
      !LITERAL.test(strip(modQueueSrc)) &&
      /useModerationReasons/.test(modQueueSrc) &&
      !KEY_UNION.test(typesSrc),
    controlOk
      ? `literal in ModeratorQueue ${LITERAL.test(strip(modQueueSrc))}, hook called ${/useModerationReasons/.test(modQueueSrc)}, key union in types/database.ts ${KEY_UNION.test(typesSrc)}\n` +
        '          The FK into moderation_reasons is the constraint now; a second list cannot be kept in step (C14).'
      : 'CONTROL FAILED: the scanner no longer catches a planted literal array, or now catches a\n' +
        '          comment. 96 proves nothing until it is fixed.')
}

// 97 — retiring a reason must not rewrite history. `moderation_reasons` is the
// substrate a Community Council would later read (spec §2.1), so a row is retired
// with is_active = false and NEVER deleted: an old action_log or flags row must keep
// resolving to the reason it was filed under. The two readers therefore ask different
// questions — the PICKER offers active rows, the RESOLVER answers for every row — and
// a single filtered read would silently blank the label on historical rows.
{
  const ROWS = [
    { key: 'spam',           label: 'Spam',           appliesTo: ['flag', 'removal'], sortOrder: 10, isActive: true },
    { key: 'harassment',     label: 'Harassment',     appliesTo: ['flag', 'removal'], sortOrder: 20, isActive: true },
    { key: 'misinformation', label: 'Misinformation', appliesTo: ['flag', 'removal'], sortOrder: 30, isActive: false },
    { key: 'other',          label: 'Other',          appliesTo: ['flag', 'removal'], sortOrder: 40, isActive: true },
    { key: 'off_topic',      label: 'Off topic',      appliesTo: ['removal'],         sortOrder: 50, isActive: true },
  ]
  const picker = pickerOptions(ROWS, 'flag')

  check(97, 'a retired reason still resolves for rows filed under it, and is no longer offered',
    // The retired row still answers — this is the half that protects history.
    resolveReasonLabel(ROWS, 'misinformation') === 'Misinformation' &&
      // ...and is gone from the picker.
      picker.every((o) => o.key !== 'misinformation') &&
      // The control: the picker is not simply empty, and it respects applies_to —
      // without these two clauses a pickerOptions that returned [] would pass.
      picker.length === 3 &&
      picker.every((o) => o.key !== 'off_topic') &&
      // Order is the column, not insertion order.
      picker.map((o) => o.key).join(',') === 'spam,harassment,other' &&
      // An unknown key degrades to itself rather than to undefined on screen.
      resolveReasonLabel(ROWS, 'never_existed') === 'never_existed',
    'Either a retired reason stopped resolving (history rewritten), or it is still being\n' +
      '          offered, or the picker ignores applies_to / sort_order.')
}

// 98 — §12.1 of the consoles design. `public.admin_users` means "an admin of
// SOMETHING at EV", which is not the same question as "a Civic Spaces moderator".
// All three of its rows join cleanly to connected_profiles, which is exactly what
// made `INSERT … SELECT FROM public.admin_users` look like the obvious seed — and
// it would have handed mod_action (SECURITY DEFINER, owned by postgres, BYPASSRLS,
// platform-wide suspend) to an account added a month earlier for an unrelated
// product. Chris, 2026-12-29: "No on Deb, she's not intended as a Super Admin,
// just an admin for CTC, for now."
//
// 🔴 The point is not the two rows this saved. It is that an admin added UPSTREAM,
//    for something that is not this app, must never become a moderator here by
//    arriving.
{
  let seedSrc = ''
  try {
    seedSrc = readFileSync(
      new URL('../supabase/migrations/20261229010100_moderator_tiers.sql', import.meta.url), 'utf8')
  } catch {
    // Absent file reads as empty, so this fails as a FAIL rather than erroring the run.
  }
  const DERIVED = /FROM\s+public\.admin_users/i
  // 🔴 Strip SQL comments FIRST. The migration's own header explains this rule using
  //    the forbidden phrase, and a guard that cannot tell a rule from a violation
  //    teaches people to delete the rule — 92 learned this the same way.
  const stripSql = (text) => text.replace(/--[^\n]*/g, '')

  // Three controls: catches a real one, ignores it in a comment, and does not fire
  // on the ordinary profiles select the seed actually uses.
  const controlOk =
    DERIVED.test(stripSql('INSERT INTO civic_spaces.moderators SELECT user_id FROM public.admin_users')) &&
    !DERIVED.test(stripSql('-- never SELECT FROM public.admin_users here\n')) &&
    !DERIVED.test(stripSql("SELECT user_id FROM civic_spaces.connected_profiles WHERE display_name = 'Kades'"))

  check(98, 'the moderator seed names accounts and never derives them from public.admin_users',
    controlOk && seedSrc.length > 0 && !DERIVED.test(stripSql(seedSrc)) && /display_name/.test(seedSrc),
    controlOk
      ? (seedSrc.length === 0
          ? '20261229010100_moderator_tiers.sql does not exist yet.'
          : 'The seed derives its rows from public.admin_users, or no longer selects on\n' +
            '          display_name. An admin added upstream for an unrelated product would become a\n' +
            '          Civic Spaces moderator by arriving (§12.1).')
      : 'CONTROL FAILED: the scanner no longer catches a planted admin_users select, or now\n' +
        '          catches an ordinary connected_profiles select. 98 proves nothing until it is fixed.')
}

// 99 — C5. Postgres grants EXECUTE to PUBLIC by default, and `anon` has resolved
// this schema since Phase 18, so EVERY SECURITY DEFINER added to civic_spaces is
// anon-callable the moment it is created. The revoke belongs beside its own
// CREATE FUNCTION.
//
// 🔴 THIS SCANS EVERY MIGRATION, NOT A LIST OF FILENAMES. The first version named
//    two files, which is `feedback_guard_blind_to_additions` in a new place: the
//    NEXT definer migration would have arrived uncovered and the guard would have
//    stayed green. The 43-banner gap was the same shape.
//
// 🔑 WHAT COUNTS AS "NEW" IS COMPUTED, NOT ACKNOWLEDGED. `CREATE OR REPLACE` on a
//    function that ALREADY EXISTS preserves its ACL (CLAUDE.md), so replacing one
//    does not re-open it and does not need a revoke. A function is new here if its
//    name appears in no EARLIER migration. That needs no allowlist to maintain and
//    no file to be forgiven by hand — which matters, because an allowlist is how a
//    guard quietly stops covering the thing it was written for.
{
  const dir = new URL('../supabase/migrations/', import.meta.url)
  // 🔑 THE RULE STARTS AT PHASE 18, and the cutoff is a fact rather than an excuse:
  //    before 20261102, `anon` held no USAGE on this schema, so it could not name a
  //    function here however the default grant read. The nine DEFINERs below that
  //    line are not debt; the rule did not exist for them. `20261030000100` is the
  //    migration that opened the schema, and it revokes all six of its own.
  const C5_IN_FORCE_FROM = '20261102'
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()
  const covered = (f) => f >= C5_IN_FORCE_FROM
  const stripSql = (text) => text.replace(/--[^\n]*/g, '')
  const DEFINER_FN = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+([a-zA-Z_.]+)\s*\(([\s\S]*?)\bAS\s*\$/gi

  const seen = new Set()
  const offenders = []
  let newDefiners = 0

  for (const file of files) {
    const body = stripSql(readFileSync(new URL(file, dir), 'utf8'))
    for (const m of body.matchAll(DEFINER_FN)) {
      const name = m[1].toLowerCase()
      const isDefiner = /SECURITY\s+DEFINER/i.test(m[2])
      const isNew = !seen.has(name)
      seen.add(name)
      if (!isDefiner || !isNew || !covered(file)) continue
      newDefiners += 1
      const short = name.split('.').pop()
      // `FROM PUBLIC` is the rule; `, anon` is belt-and-braces. Revoking from
      // PUBLIC is what removes the default grant — and the four public RPCs are
      // then GRANTed to anon deliberately, so requiring `, anon` would red-wall
      // the migration that opened the schema correctly.
      const revoked = new RegExp(
        `REVOKE\\s+(?:ALL|EXECUTE)[^;]*\\b${short}\\b[^;]*FROM\\s+PUBLIC`, 'i').test(body)
      if (!revoked) offenders.push(`${file}: ${name}`)
    }
  }

  // The control has a population to be wrong about now: a real revoke must match,
  // and the same words inside a comment must not.
  const controlOk = newDefiners > 0 &&
    /REVOKE\s+(?:ALL|EXECUTE)[^;]*\bf\b[^;]*FROM\s+PUBLIC/i
      .test('REVOKE EXECUTE ON FUNCTION civic_spaces.f(text) FROM PUBLIC, anon;') &&
    /REVOKE\s+(?:ALL|EXECUTE)[^;]*\bg\b[^;]*FROM\s+PUBLIC/i
      .test('REVOKE ALL ON FUNCTION civic_spaces.g(text) FROM PUBLIC;') &&
    !/SECURITY\s+DEFINER/i.test(stripSql('-- a SECURITY DEFINER needs its revoke\n'))

  check(99, `every NEW SECURITY DEFINER revokes from PUBLIC beside itself (${newDefiners} across ${files.length} migrations)`,
    controlOk && offenders.length === 0,
    controlOk
      ? `${offenders.join('\n          ')}\n          Anon-callable on creation; check:anon-read 3a goes red, correctly.`
      : 'CONTROL FAILED: the scanner found no new DEFINER at all, or no longer recognises a\n' +
        '          revoke, or now fires on a comment. 99 proves nothing until it is fixed.')
}

// 100/101 — the 85 trap, one surface over. The super-admin community list is
// paged, and `admin_list_communities` returns `fetched` — the row count the paged
// query READ — precisely so the client never decides "last page" from a length
// that something else may have shortened. 101 is 85's lesson about its own
// control: without it, a renamed or emptied hook file passes 100 on an empty
// string and the guard reports a protection that is no longer there.
{
  let src = ''
  try {
    src = readFileSync(new URL('../src/hooks/useAdminCommunities.ts', import.meta.url), 'utf8')
  } catch {
    // Absent reads as empty; 101 is what makes that a FAIL rather than a pass.
  }

  check(100, 'useAdminCommunities pages on what the query READ (fetched), not on the row count',
    /lastPage\.fetched\s*<\s*PAGE_LIMIT/.test(src) && !/lastPage\.rows\.length/.test(src),
    `fetched-rule ${/lastPage\.fetched\s*<\s*PAGE_LIMIT/.test(src)}, length-rule present ${/lastPage\.rows\.length/.test(src)}\n` +
      '          A length-based rule ends the list at the first page anything shortened (see 85).')

  check(101, 'CONTROL: that file really is the admin list hook (an empty file would pass 100)',
    /useInfiniteQuery/.test(src) && /admin_list_communities/.test(src),
    'useAdminCommunities.ts is missing, or no longer contains useInfiniteQuery and an\n' +
      '          admin_list_communities call. 100 is asserting about the wrong file.')
}

// ── 102-104  The invitation card (Phase 20-02 plan 2) ────────────────────────
//
// 🔴 THIS IS THE ONE STRING IN THE DESIGN THAT CANNOT BE REVISED LATER, and not
// because it is hard to edit: changing it changes the terms on people who already
// accepted on the strength of it. Chris chose the full-terms form on 2026-12-29
// over two shorter drafts, and edited it. Design §8.3.
//
// Same precedent as 49a/49b: the copy lives in a pure module so a check can reach
// it. A sentence inlined in JSX is a sentence no check can reach, which is exactly
// how replyClosedFallbackSentence drifted and told a member on the FEED that
// replying was unavailable.

check(
  102,
  "the invitation card's headings and both moderation bullets are Chris's words, verbatim",
  CARD_COPY.whoCanRead === 'WHO CAN READ THIS' &&
    CARD_COPY.whoCant === "WHO CAN'T" &&
    CARD_COPY.howModerationWorks === 'HOW MODERATION WORKS' &&
    CARD_COPY.moderationBullets[0] === 'Moderators can remove posts and remove members' &&
    CARD_COPY.moderationBullets[1] === 'Every removal is shown to members, with the reason' &&
    CARD_COPY.profileLine === 'Your membership stays off your profile unless you turn it on.' &&
    // 🔴 `evAdminsBullet` CARRIES NO QUALIFIER, and that is the single most
    //    deliberate edit on this card. An earlier draft read "EV admins —
    //    recorded each time"; Chris cut it because it "wasn't very clearly
    //    explained". Unpinned, anyone could restore it and every check would
    //    stay green while the terms changed.
    CARD_COPY.evAdminsBullet === 'EV admins' &&
    CARD_COPY.cantBullets.length === 1 &&
    CARD_COPY.cantBullets[0] === 'Everyone else, signed in or not' &&
    CARD_COPY.link === 'How communities work' &&
    CARD_COPY.accept === 'Accept' &&
    CARD_COPY.decline === 'Decline',
  'this copy is the terms people accept on. Changing it changes the terms for\n' +
    '          everyone who already did. The moderation block states the power and the\n' +
    "          transparency TOGETHER — the reach is not worth stating without the check on\n" +
    '          it, and the check is not credible without the reach.',
)

check(
  103,
  'the moderator byline is GENERATED at 0, 1, 2 and 3+ moderators',
  moderatorByline([]) === 'Moderated by this community' &&
    moderatorByline(['Ada']) === 'Moderated by Ada' &&
    moderatorByline(['Ada', 'Grace']) === 'Moderated by Ada and Grace' &&
    moderatorByline(['Ada', 'Grace', 'Edsger']) === 'Moderated by Ada and 2 others',
  'the plural case is LIVE in EV Volunteers today (two moderators), so a byline that\n' +
    '          only ever sees one is an assertion that passes on the one case that works.\n' +
    '          The zero case is a community whose moderators have all left: it must not\n' +
    '          render "Moderated by" and then nothing.',
)

check(
  104,
  'no person or community display name is a literal in the card module',
  (() => {
    const src = readFileSync(new URL('../src/lib/invitationCard.ts', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')
    return !/Kades|chrisandrewsedu|Braver\s*Angels|EV\s*Volunteer/i.test(src)
  })(),
  'guard 92 forbids a COMMUNITY display name in src/; a PERSON\'s name is the same\n' +
    '          rule (design §8.3: "no name is a literal in src/"). Every name on this card —\n' +
    '          the byline, the community, the A1 notice — arrives as an argument.',
)

// ── 105  The invite notification type (Phase 20-02 plan 2) ───────────────────
//
// 🔴 TWO COPIES THAT MUST AGREE, and unlike the moderation vocabulary this one is
// CORRECTLY two copies. `NotificationEventType` stays a TypeScript union where
// `FlagCategory` was widened to `string` in plan 1, and the two cases are
// opposites: a moderation reason is DATA a super-admin adds as a row, while an
// event type needs a render branch in NotificationItem.tsx to mean anything, so a
// value with no branch is a bug the union correctly refuses. Do not "finish plan
// 1's job" by widening this one — a notification written with a type the client
// cannot render is a blank row in the bell.

check(
  105,
  "NotificationEventType, the migration's CHECK and NotificationItem all know 'community_invite'",
  (() => {
    const ts = readFileSync(new URL('../src/types/database.ts', import.meta.url), 'utf8')
    const item = readFileSync(new URL('../src/components/NotificationItem.tsx', import.meta.url), 'utf8')
    let sql = ''
    try {
      sql = readFileSync(
        new URL('../supabase/migrations/20261229020000_community_invites.sql', import.meta.url),
        'utf8',
      )
    } catch {
      // Absent reads as empty, which fails below rather than throwing and taking
      // the whole run with it.
    }
    return /'community_invite'/.test(ts) && /'community_invite'/.test(sql) && /'community_invite'/.test(item)
  })(),
  "the CHECK constraint, the union and the render branch are three places one event\n" +
    '          type has to exist. Two of three ships a notification nobody can read.',
)

// ── 106  The A1 gate (Phase 20-02 plan 2) ────────────────────────────────────
//
// 🔴 C10, AND IT IS A CORRECTNESS REQUIREMENT, NOT A PREFERENCE. The ev-accounts
// engine reconciles the volunteer roster on EVERY /assign, deleting a membership
// whose role grant is absent and re-inserting it where it is present. So against
// a community whose slice is still `volunteer`, an accepted invite is SILENTLY
// DELETED on the invitee's next /assign — and later, a removal is silently undone
// AFTER it has already been announced with a reason attached. A member would be
// told they were removed, and still be in the room.
//
// Both membership writers must refuse, server-side. The UI notice is a courtesy;
// this is the gate.

check(
  106,
  'both membership writers gate on the slice actually being a community (C10)',
  (() => {
    let sql = ''
    try {
      sql = readFileSync(
        new URL('../supabase/migrations/20261229020100_invite_lifecycle.sql', import.meta.url),
        'utf8',
      ).replace(/^\s*--.*$/gm, '')
    } catch {
      return false
    }
    const bodies = sql.split(/CREATE OR REPLACE FUNCTION/).slice(1)
    const writers = bodies.filter((b) =>
      /^\s*civic_spaces\.(invite_to_community|accept_community_invite)\b/.test(b),
    )
    // 🔴 ASSERT THE GATE, NOT ONE PHRASING OF IT. The plan's draft of this check
    // looked for the literal `slice_type = 'community'`; the implementation reads
    // the type into a variable so it can tell "no such community" from "wrong
    // type" and give different errors. A guard pinned to a spelling fails on
    // correct code and passes on a comment, so it asserts the three things that
    // have to be present together: the column is read, the refusal is raised, and
    // it is raised with the sentence a moderator can act on.
    return (
      writers.length === 2 &&
      writers.every(
        (b) =>
          /slice_type/.test(b) &&
          /this community is still managed elsewhere/.test(b),
      )
    )
  })(),
  "invite_to_community and accept_community_invite must BOTH check it. Gating only\n" +
    '          the invite lets an invite sent before a type change be accepted after it.',
)

// ── 107  The roster is an ATTRIBUTION read (Phase 20-02 plan 2) ──────────────
//
// 🔴 §8.8: "A moderator must see every member in order to remove one, suspended
// members included." The roster must NOT go through `discoverable_members` and
// must NOT filter on is_suspended. The invite SEARCH is the opposite and stays
// on that RPC (C3) — the two sit on opposite sides of the same distinction.
//
// 🔴 THIS GUARD READS THE SQL, NOT THE HOOK, AND THAT IS THE POINT. Guard 82
// enumerates files that read `connected_profiles` directly or call
// `discoverable_members`; `useCommunityRoster` does neither, because the names
// are resolved inside the DEFINER. So 82 cannot see this reader at all, and
// adding it to 82's ROLE map would make that guard fail as "classified but not
// found". The decision moved into SQL, so the check moves with it.

check(
  107,
  'community_roster is an attribution read: no discoverable_members, no suspension filter',
  (() => {
    let sql = ''
    try {
      sql = readFileSync(
        new URL('../supabase/migrations/20261229020200_roster_and_appointment.sql', import.meta.url),
        'utf8',
      )
    } catch {
      return false
    }
    const i = sql.indexOf('FUNCTION civic_spaces.community_roster')
    if (i < 0) return false
    // The body ends at the next CREATE OR REPLACE, or at the REVOKE block.
    const rest = sql.slice(i)
    const end = rest.indexOf('CREATE OR REPLACE FUNCTION', 10)
    const body = (end > 0 ? rest.slice(0, end) : rest).replace(/^\s*--.*$/gm, '')
    return !/discoverable_members/.test(body) && !/is_suspended/.test(body)
  })(),
  'a suspension filter here takes a suspended member off the roster, which is the one\n' +
    '          list a moderator needs them on in order to act. Routing it through\n' +
    '          discoverable_members does the same thing by another route.',
)

// ── 108-109  The roster's pagination (Phase 20-02 plan 2) ────────────────────
//
// 🔴 THE SAME SHAPE AS 85 AND 100, AND IT BREAKS THE SAME WAY. The roster pages
// on slice_members and resolves profiles alongside, so "a short page is the last
// page" measured on the mapped array ends the list at the first row anything
// shortened. Page on what the paged query READ — `fetched` — which is why
// community_roster returns it at all (§8.6).
{
  let src = ''
  try {
    src = readFileSync(new URL('../src/hooks/useCommunityRoster.ts', import.meta.url), 'utf8')
  } catch {
    // Absent reads as empty; 109 is what makes that a FAIL rather than a pass.
  }

  check(108, 'useCommunityRoster pages on what the query READ (fetched), not on the row count',
    /lastPage\.fetched\s*<\s*PAGE_LIMIT/.test(src) && !/lastPage\.rows\.length/.test(src),
    `fetched-rule ${/lastPage\.fetched\s*<\s*PAGE_LIMIT/.test(src)}, length-rule present ${/lastPage\.rows\.length/.test(src)}\n` +
      '          A length-based rule stops the roster at the first page anything shortened,\n' +
      '          hiding every member after it — the exact failure 85 was written for.')

  check(109, 'CONTROL: that file really is the roster hook (an empty file would pass 108)',
    /useInfiniteQuery/.test(src) && /community_roster/.test(src),
    'useCommunityRoster.ts is missing, or no longer contains useInfiniteQuery and a\n' +
      '          community_roster call. 108 is asserting about the wrong file.')
}

// ── 110  Every notification type can be ACTED ON, not just rendered ──────────
//
// 🔴 A RENDER BRANCH IS NOT A DESTINATION. `community_invite` had a branch in
// NotificationItem and none in NotificationList's tap handler, so the bell said
// "Ada invited you to X", the row went from bold to normal on tap, and nothing
// happened — on the one notification whose entire job is to make someone go
// somewhere. The route existed and nothing linked to it; the harness reached it
// with page.goto and so could not see the gap.
//
// This asserts the pair for every type: a type the client can receive must have
// somewhere to send the reader, or be deliberately listed as terminal.

{
  const item = readFileSync(new URL('../src/components/NotificationItem.tsx', import.meta.url), 'utf8')
  const list = readFileSync(new URL('../src/components/NotificationList.tsx', import.meta.url), 'utf8')
  const types = readFileSync(new URL('../src/types/database.ts', import.meta.url), 'utf8')

  // 🔴 LINE-ENDING AGNOSTIC, AND THAT IS NOT PEDANTRY. This read \n\n until
  // 2026-12-30, so it found the union on CI (LF) and found NOTHING on a Windows
  // checkout (CRLF) -- green in one place, "0 declared" in the other, for the
  // same commit. That is the banners:check failure class: a guard that is red on
  // the machine where the work happens teaches people to ignore it.
  const union = types.match(/export type NotificationEventType =([\s\S]*?)\r?\n\s*\r?\n/)?.[1] ?? ''
  const declared = [...union.matchAll(/'([a-z_]+)'/g)].map((m) => m[1])

  // `warn` is terminal ON PURPOSE: it reports a moderator decision about the
  // reader's own post and there is no surface to open for it yet. Listed, not
  // inferred, so adding a type never lands here silently.
  const TERMINAL = ['warn']

  const unroutable = declared.filter((t) => !TERMINAL.includes(t) && !list.includes(`'${t}'`))
  const unrendered = declared.filter((t) => !item.includes(`'${t}'`))

  check(110, `every notification type is both rendered and routable (${declared.length} declared)`,
    declared.length >= 5 && unroutable.length === 0 && unrendered.length === 0,
    `${unroutable.length ? `NO TAP DESTINATION: ${unroutable.join(', ')}\n          The bell shows it, the reader taps it, and nothing happens.\n          ` : ''}` +
      `${unrendered.length ? `NO RENDER BRANCH: ${unrendered.join(', ')} — a blank row in the bell.\n          ` : ''}` +
      `${declared.length < 5 ? 'the union did not parse; this assertion proved nothing.' : ''}`)
}

// ── 111  The suspension gate reaches the new DEFINERs ────────────────────────
//
// 🔴 THE TWELFTH PATH (20261213000000 §"no policy can reach it"). These
// functions are SECURITY DEFINER owned by `postgres`, which holds BYPASSRLS, so
// their bodies run with all thirteen RESTRICTIVE suspension policies SKIPPED.
// The gate has to be a line inside the function — which is exactly what
// 20261229000000 added to `mod_action`, and what every moderator-power function
// added since has to carry too.
//
// Scenario this exists for: a moderator is suspended for harassment inside a
// community, and still removes the co-moderator who reported them, revokes
// their invites, and invites two allies. Nothing refuses.
//
// ⚠ `leave_community` is deliberately NOT in this list — see the ledger. Leaving
//   is not a power over anyone else, and a suspended member who wants out of a
//   room should not be held in it.

{
  const GATED = [
    'invite_to_community',
    'accept_community_invite',
    'revoke_community_invite',
    'appoint_community_moderator',
    'remove_community_moderator',
    'set_moderator_can_invite',
    // Plan 3. Removal is the sharpest version of the scenario above: a moderator
    // suspended for harassment inside a community, removing the co-moderator who
    // reported them and taking down their posts.
    'community_remove_post',
    'remove_community_member',
    // Filing an appeal is a write a suspended account must not make either: an
    // appeal is a claim on two platform moderators' attention.
    'file_appeal',
    // Deciding an appeal is the highest-power act in this design.
    'uphold_appeal',
    'reject_appeal',
    // Handing someone mod_action -- which carries platform-wide suspend -- is
    // the sharpest write in the schema.
    'appoint_platform_moderator',
    'remove_platform_moderator',
    'set_community_settings',
    // 🔑 set_community_display LOOKS like leave_community -- a member changing
    //    their OWN setting -- and it is the one function where that resemblance
    //    is misleading. Leaving WITHDRAWS something; this PUBLISHES a private
    //    community's existence to the member's friends or to anyone. A suspended
    //    member turning their membership on is anti-goal 1 performed by the one
    //    account the platform has already judged. So it is gated and
    //    leave_community is not.
    'set_community_display',
  ]
  // ⚠ The four admin READ mirrors are deliberately NOT here. Reading is not a
  //   power over anyone, and a suspended super-admin who can still look is the
  //   correct shape -- the same judgement leave_community and get_mod_queue carry.
  // ⚠ get_mod_queue is deliberately NOT in this list, for leave_community's
  //   reason: READING a queue is not a power over anyone, and a suspended
  //   moderator who can still see it but cannot act in it is the correct shape.
  //   mod_action already carries the gate on the acting half.
  const sql = ['20261229020100_invite_lifecycle', '20261229020200_roster_and_appointment',
               '20261230000100_community_removal', '20261230000400_appeals',
               '20261230000500_appeal_decisions', '20261230000600_admin_reach',
               '20261230000700_member_display_and_settings']
    .map((f) => {
      try {
        return readFileSync(new URL(`../supabase/migrations/${f}.sql`, import.meta.url), 'utf8')
      } catch {
        return ''
      }
    })
    .join('\n')
    .replace(/^\s*--.*$/gm, '')

  const bodies = sql.split(/CREATE OR REPLACE FUNCTION/).slice(1)
  const missing = GATED.filter((name) => {
    const body = bodies.find((b) => new RegExp(`^\\s*civic_spaces\\.${name}\\b`).test(b))
    return !body || !/connect\.caller_may_write\(\)/.test(body)
  })

  check(111, `every new moderator-power DEFINER calls connect.caller_may_write() (${GATED.length} checked)`,
    bodies.length > 0 && missing.length === 0,
    `${missing.length ? `NOT GATED: ${missing.join(', ')}\n          ` : ''}` +
      'these run with every RESTRICTIVE suspension policy skipped, so a suspended\n' +
      '          moderator keeps the power unless the function refuses in its own body.')
}

// ── 112  The record cannot hold a reasonless removal (Phase 20-02 plan 3) ───
//
// 🔴 §2.1: "a prose field nobody was forced to fill is a blank row with a
// timestamp, and no jury can read it." The required reason is the substrate a
// Community Council would later read, so the requirement lives in a CHECK
// CONSTRAINT rather than only in the two removal functions: a function is ONE
// writer and the table is EVERY writer, including the next one somebody adds.
//
// `subject_named` is the second half. Whether a removal named the person it was
// about is decided from roster_visibility AT THE MOMENT OF REMOVAL and stored --
// never derived at render from the community's CURRENT setting, or flipping
// roster_visibility to 'members' retroactively names everyone removed while it
// was 'anonymous', to the whole community, about people who had no say in it.

check(
  112,
  'the TABLE refuses a reasonless removal, and records whether it named its subject',
  (() => {
    let sql = ''
    try {
      sql = readFileSync(
        new URL('../supabase/migrations/20261230000000_the_record.sql', import.meta.url),
        'utf8',
      ).replace(/^\s*--.*$/gm, '')
    } catch {
      // Absent reads as empty, which fails below rather than throwing and taking
      // the whole run with it.
      return false
    }
    return (
      /action_log_removal_needs_a_reason/.test(sql) &&
      /action_log_member_removal_records_naming/.test(sql) &&
      /community_remove_post/.test(sql) &&
      /community_remove_member/.test(sql)
    )
  })(),
  'a removal with no reason breaks the invitation card\'s own promise -- "Every removal\n' +
    '          is shown to members, with the reason" -- and leaves a Council a timestamp to\n' +
    '          read. The CHECK is what makes it impossible rather than merely discouraged.',
)

// ── 113  A removal reason has to be a LIVE removal reason (plan 3) ───────
//
// 🔴 §8.7: retiring a reason is `is_active = false`, NEVER a delete, so that an
// old row keeps resolving to the reason it was filed under. The two halves of
// that rule pull in opposite directions and both have to be enforced in the
// right place:
//
//   * the RESOLVER must not filter is_active   -- or history gets rewritten;
//   * the WRITER must                          -- or a moderator files a removal
//                                                 under a key the picker stopped
//                                                 offering, or under a flag-only
//                                                 key like a future "duplicate".
//
// Assertion 97 pins the resolver half in src/lib/moderationReasons.ts. This pins
// the writer half, in the only place that can enforce it: a stale tab, a replayed
// request and a hand-rolled PostgREST call all reach the function, and none of
// them goes near the picker.
//
// The consequence of getting it wrong is on the one surface whose promise cannot
// be revised -- "Every removal is shown to members, with the reason".

check(
  113,
  'both removal functions refuse a reason that is retired or not a removal reason',
  (() => {
    let sql = ''
    try {
      sql = readFileSync(
        new URL('../supabase/migrations/20261230000100_community_removal.sql', import.meta.url),
        'utf8',
      ).replace(/^\s*--.*$/gm, '')
    } catch {
      return false
    }
    const bodies = sql.split(/CREATE OR REPLACE FUNCTION/).slice(1)
    const removers = bodies.filter((b) =>
      /^\s*civic_spaces\.(community_remove_post|remove_community_member)\b/.test(b),
    )
    // Three things together, not one spelling of them: the active flag is read,
    // the applies_to array is read, and 'removal' is the value it is read for.
    return (
      removers.length === 2 &&
      removers.every((b) => /is_active/.test(b) && /applies_to/.test(b) && /'removal'/.test(b))
    )
  })(),
  'a removal filed under a retired or flag-only key resolves to nothing on the\n' +
    '          member-facing History -- on the one surface whose promise is "every removal\n' +
    '          is shown to members, with the reason".',
)

// ── 114  A post with no remover renders what it renders TODAY (plan 3) ────
//
// 🔴 THIS IS THE ONE ABOUT LIVE DATA, NOT ABOUT A FUTURE INPUT. Measured on
// production 2026-12-30: 4 posts, 2 of them soft-deleted, 0 of them with a
// remover -- and there is NO BACKFILL, by decision (§8.4: "Posts already removed
// stay invisible. They carry no reason and no actor, so a tombstone for them
// would render an accusation with a blank subject"). So on the day this ships,
// every soft-deleted post in the database is the middle state. A two-state
// reading of these columns paints "Removed by  --  " over all of them, on the
// first page load, in every slice.
//
// The middle state also covers a second case that must never be separated from
// it: an author deleting their OWN post. `useDeletePost` sets exactly the bit
// `mod_action`'s remove branch sets, so the data cannot tell the two apart, and
// inventing a distinction would be inventing an accusation.
//
// The evaluation is wrapped because a module whose functions throw would
// otherwise take the whole guard run down with it instead of failing here.

check(
  114,
  'a post with no remover renders what it renders today -- three states, not two',
  (() => {
    try {
      return (
        tombstoneState({ is_deleted: false, removed_by: null }) === 'visible' &&
        tombstoneState({ is_deleted: true, removed_by: null }) === 'withdrawn' &&
        tombstoneState({ is_deleted: true, removed_by: 'u1' }) === 'removed' &&
        // 🔴 BYTE FOR BYTE what PostCard rendered before tombstones existed. The
        // middle state is not a new state and must not read as a new one.
        WITHDRAWN_SENTENCE === '[Post deleted]' &&
        // Both halves of a real tombstone, in one sentence.
        tombstoneLine('Ada', 'Harassment') === 'Removed by Ada \u2014 Harassment' &&
        // \U0001f534 AND THE DEGENERATE CASES NEVER RENDER A BLANK. remover_name comes
        // from a LEFT JOIN on connected_profiles, so it is NULL for a moderator
        // whose account was deleted -- a real row, not a hypothetical. The
        // sentence degrades to something true instead of to "Removed by  \u2014 ".
        tombstoneLine(null, 'Harassment') === 'Removed by a moderator \u2014 Harassment' &&
        tombstoneLine('Ada', null) === 'Removed by Ada' &&
        tombstoneLine(null, null) === 'Removed by a moderator' &&
        !tombstoneLine(null, null).includes('\u2014')
      )
    } catch {
      return false
    }
  })(),
  'every soft-deleted post in production today carries no actor and no reason.\n' +
    '          Reading these two columns as a boolean renders an accusation with a blank\n' +
    '          subject over all of them -- including posts their own authors withdrew.',
)

// ── 115  The member-facing History names nobody it may not name (plan 3) ──
//
// 🔴 THE ONE NEW LEAK THIS DESIGN COULD INTRODUCE (§10). Announcing "X was
// removed, for this reason" to a community whose roster_visibility is
// 'anonymous' tells everyone X was a member. For a regular poster that is no new
// information; for a LURKER WHO NEVER POSTED, the announcement is the only thing
// that ever revealed they were in the room, and it arrives on their way out with
// a reason attached.
//
// 🔴 EXACTLY ONE SURFACE UNNAMES. §8.4's table keeps four others NAMED: the
// notification to the removed member, the moderator's own History and Manage tab,
// the super-admin console and action_log itself, and a tombstone on that member's
// own removed post. A guard written as "no name anywhere" would go red on all
// four, which is how a guard gets relaxed until it means nothing. Both arms are
// asserted here for that reason.

check(
  115,
  'a member-facing removal entry names nobody; the moderator arm names them',
  (() => {
    try {
      const base = { action: 'community_remove_member', actorName: 'Ada',
                     reasonLabel: 'Harassment', reasonNote: null }
      return (
        historyLine({ ...base, subjectName: null, viewerIsModerator: false })
          === 'Ada removed a member \u2014 Harassment' &&
        historyLine({ ...base, subjectName: 'Grace', viewerIsModerator: true })
          === 'Ada removed Grace \u2014 Harassment' &&
        // \U0001f534 NEVER THE WORD "null". A template literal over a nullable field is
        //    how an unnamed entry becomes "Ada removed null".
        !historyLine({ ...base, subjectName: null, viewerIsModerator: false }).includes('null') &&
        // \U0001f534 A REVERSAL NAMES THE MODERATOR WHOSE ACTION WAS REVERSED, NOT THE
        //    ONE WHO REVERSED IT. `actorName` on an appeal row is the EV
        //    moderator who DECIDED it, so a sentence built from that column told
        //    a community, by name, that EV performed the removal it had just
        //    undone. Caught in the final review.
        historyLine({ action: 'appeal_upheld', actorName: 'Chris', reversedActorName: 'Ada',
                      targetType: 'user', subjectName: null,
                      reasonLabel: 'Harassment', reasonNote: null, viewerIsModerator: false })
          === 'Empowered.vote reinstated a member Ada removed \u2014 Harassment' &&
        // \U0001f534 ...AND A RESTORED POST IS NOT A REINSTATED MEMBER. One action
        //    covers both branches, so without target_type a restored post was
        //    announced to the community as a membership reinstatement.
        historyLine({ action: 'appeal_upheld', actorName: 'Chris', reversedActorName: 'Ada',
                      targetType: 'post', subjectName: null,
                      reasonLabel: 'Spam', reasonNote: null, viewerIsModerator: false })
          === 'Empowered.vote restored a post Ada removed \u2014 Spam' &&
        // The decider's name must NOT appear as the remover in either sentence.
        !historyLine({ action: 'appeal_upheld', actorName: 'Chris', reversedActorName: 'Ada',
                       targetType: 'user', subjectName: null,
                       reasonLabel: null, reasonNote: null, viewerIsModerator: false })
          .includes('Chris') &&
        // An admin read is collapsed per admin per day and names no post.
        historyLine({ action: 'admin_read', actorName: 'Ada', subjectName: null,
                      reasonLabel: null, reasonNote: null, viewerIsModerator: false })
          === 'An Empowered.vote administrator read this community' &&
        // An action with no sentence must not render its raw key at a member.
        !historyLine({ action: 'something_new', actorName: null, subjectName: null,
                       reasonLabel: null, reasonNote: null, viewerIsModerator: false })
          .includes('something_new')
      )
    } catch {
      return false
    }
  })(),
  "§8.4: named where roster_visibility = 'members', unnamed -- \"a member was\n" +
    '          removed, for this reason\" -- where it is \'anonymous\'. The community still\n' +
    "          sees the moderator's pattern, which is what the scrutiny is for, without\n" +
    '          undoing a setting it had already made.',
)

// ── 116  ...and the SERVER is what withholds it ───────────────────────
//
// 🔴 115 PINS THE SENTENCE; THIS PINS THE PAYLOAD. A client that receives the
// name and declines to paint it has already leaked it to anyone with a network
// tab -- the same reason the discovery/attribution split had to move into
// `discoverable_members` (CA_0749) rather than stay a client `.not(...)`.
//
// It also pins that the decision is read from the STORED flag rather than from
// the community's current roster_visibility: deriving it at render means
// flipping that setting to 'members' retroactively names everyone removed while
// it was 'anonymous'.

check(
  116,
  'community_history withholds the name server-side, from the STORED naming flag',
  (() => {
    let sql = ''
    try {
      sql = readFileSync(
        new URL('../supabase/migrations/20261230000300_community_history.sql', import.meta.url),
        'utf8',
      ).replace(/^\s*--.*$/gm, '')
    } catch {
      return false
    }
    const body = sql.split(/CREATE OR REPLACE FUNCTION/).slice(1)
      .find((b) => /^\s*civic_spaces\.community_history\b/.test(b)) ?? ''
    // The stored flag is read, the name is nulled under a CASE that mentions it,
    // and roster_visibility is NOT consulted here (that is the write side's job).
    return (
      /subject_named/.test(body) &&
      /CASE\s+WHEN[\s\S]{0,400}subject_named[\s\S]{0,300}END/i.test(body) &&
      !/roster_visibility/.test(body)
    )
  })(),
  'a name the server sends is a name the viewer has, whatever the component does\n' +
    '          with it. And reading roster_visibility HERE instead of the stored flag would\n' +
    '          let one settings change rewrite every past removal announcement.',
)

// ── 117  The History pages on what it READ, not on what the collapse left ──
//
// 🔴 check:write-access 85 FOR THE FOURTH TIME, and the first where the thing
// that shrinks the page is a COLLAPSE rather than a filter. community_history
// folds an administrator's reads to one row per day, so a page of 50 rows can
// render as 12 -- and "a short page is the last page" would stop a community's
// trail at its first busy day and hide every removal older than it.
//
// 85 exists because useMemberDirectory paged on what survived a filter and would
// have stopped the member directory at the first suspended member in user_id
// order. Same shape, different scissors.

{
  const historySrc = readFileSync(new URL('../src/hooks/useCommunityHistory.ts', import.meta.url), 'utf8')

  check(117, 'useCommunityHistory pages on what the query READ (fetched), not on the row count',
    /fetched/.test(historySrc) &&
      !/getNextPageParam[\s\S]{0,200}rows\.length/.test(historySrc) &&
      /useInfiniteQuery/.test(historySrc),
    'getNextPageParam reads the rendered length. One busy day in a community\'s\n' +
      '          history would end its trail there.')

  check(118, 'CONTROL: that file really is the history hook (an empty file would pass 117)',
    /community_history/.test(historySrc) && /HISTORY_PAGE_LIMIT/.test(historySrc),
    'the file 117 scanned does not call the RPC it is supposed to page. 117 asserted nothing.')
}

// ── 119  One appeal per action, and the queue says where an item came from ─
//
// 🔴 C7, MEASURED: get_mod_queue joins flags to content with NO SLICE SCOPING,
// so a flagged post inside a private community ALREADY surfaces its body to any
// platform moderator -- unlogged and unlabelled. Chris's tier split (§8.1) puts
// flags with platform moderators ON PURPOSE, so the fix is NOT to restrict the
// queue: it is to LABEL each item with the community it came from and LOG the
// read the same way §8.5 logs an admin opening one. Leaving it unlogged would
// make the invitation card's "EV admins" true and anti-goal 3 ("an admin read
// that leaves no trace") false at the same time.
//
// 🔴 AND ONE APPEAL PER ACTION. Two appeals on one removal is a queue the two
// platform moderators cannot work, and a second uphold would write a membership
// row that is already there.

check(
  119,
  'one appeal per action; the queue labels its community and logs the read',
  (() => {
    let sql = ''
    try {
      sql = readFileSync(
        new URL('../supabase/migrations/20261230000400_appeals.sql', import.meta.url),
        'utf8',
      ).replace(/^\s*--.*$/gm, '')
    } catch {
      return false
    }
    const unique =
      /action_log_id[^,\n]*\bUNIQUE\b/i.test(sql) || /UNIQUE\s*\(\s*action_log_id\s*\)/i.test(sql)
    const labelled = /community_name/.test(sql) && /item_type/.test(sql)
    const logged = /'queue_read'/.test(sql)
    return unique && labelled && logged
  })(),
  'an unlabelled queue item is a private community\'s content read with nothing\n' +
    '          saying whose it was; an unlogged one is the reach the invitation card\n' +
    '          promises to record, unrecorded.',
)

// ── 120  The ONE deliberate crossing, authorised on the PLATFORM tier ────
//
// 🔴 §8.4: uphold_appeal is "a platform moderator WRITING INTO A COMMUNITY THEY
// DO NOT MODERATE -- its authorisation branch is the one place in this design
// where community scope is deliberately crossed. Test that branch directly; a UI
// that hides the button is not the gate."
//
// 🔴 A `community_moderators` CLAUSE HERE WOULD BE WRONG IN BOTH DIRECTIONS. As
// an OR it widens the decision to the very moderator being appealed against --
// being able to review your own removal is not review. As an AND it narrows it
// to nobody, because a platform moderator is precisely the person who does not
// moderate the community in question. So the gate is `civic_spaces.moderators`
// and nothing else, and this asserts the absence as hard as the presence.

check(
  120,
  'uphold_appeal and reject_appeal authorise on the PLATFORM tier, never on community moderation',
  (() => {
    let sql = ''
    try {
      sql = readFileSync(
        new URL('../supabase/migrations/20261230000500_appeal_decisions.sql', import.meta.url),
        'utf8',
      ).replace(/^\s*--.*$/gm, '')
    } catch {
      return false
    }
    const deciders = sql.split(/CREATE OR REPLACE FUNCTION/).slice(1)
      .filter((b) => /^\s*civic_spaces\.(uphold_appeal|reject_appeal)\b/.test(b))
    return (
      deciders.length === 2 &&
      deciders.every((b) => /civic_spaces\.moderators/.test(b) && !/community_moderators/.test(b))
    )
  })(),
  'as an OR it lets the moderator being appealed against decide the appeal; as an\n' +
    '          AND it lets nobody decide one. The gate is the platform tier alone.',
)

// ── 121  Every admin reach function leaves a trace ───────────────────
//
// 🔴 ANTI-GOAL 3: "an admin read that leaves no trace". §8.5: the log is what
// makes the reach legitimate rather than merely available -- and it protects the
// admin as much as the member. The invitation card says "EV admins" can read a
// community, and the governance page says the fact is recorded; both are claims
// this assertion is the only thing holding up.
//
// 🔴 A STABLE FUNCTION CANNOT INSERT, so a mirror quietly marked STABLE would
// be a read that leaves no trace while still compiling and still returning the
// right rows. The volatility is checked in the migration's own verify block; the
// INSERT is checked here, because a reviewer reading the diff sees this file.

check(
  121,
  'every admin reach function writes its own trail row, gated on the super-admin flag',
  (() => {
    let sql = ''
    try {
      sql = readFileSync(
        new URL('../supabase/migrations/20261230000600_admin_reach.sql', import.meta.url),
        'utf8',
      ).replace(/^\s*--.*$/gm, '')
    } catch {
      return false
    }
    const MIRRORS = ['admin_community_feed', 'admin_community_post',
                     'admin_community_replies', 'admin_community_roster']
    const bodies = sql.split(/CREATE OR REPLACE FUNCTION/).slice(1)
    const ok = MIRRORS.every((name) => {
      const body = bodies.find((b) => new RegExp(`^\\s*civic_spaces\\.${name}\\b`).test(b))
      return !!body && /log_admin_read/.test(body) && /is_super_admin/.test(body)
    })
    // \U0001f534 AND THE HELPER IS NOT CALLABLE BY A CLIENT. If it were, the logging
    //    could be "moved" to a call site that is simply never made.
    const helperShut = /REVOKE EXECUTE ON FUNCTION civic_spaces\.log_admin_read\(uuid\)[^;]*FROM PUBLIC, anon/.test(sql)
      && !/GRANT EXECUTE ON FUNCTION civic_spaces\.log_admin_read/.test(sql)
    return ok && helperShut
  })(),
  'a mirror that does not log is a read with no trace, which is the one thing\n' +
    '          §8.5 says must not exist -- and a loggable-by-the-client helper is the\n' +
    '          same hole with an extra step.',
)

// ── 122  Effective display is decided on the SERVER, by all three terms ──
//
// 🔴 ANTI-GOAL 1: "a community whose existence or membership leaks to people
// outside it." §8.8: if several members of a private community display it
// publicly, the community's existence and a partial roster become readable by
// anyone -- "for the PTA case that is a list of parents at a named school."
//
// Three terms, ALL of them, and all of them server-side:
//   1. communities.allow_member_display  (the community's veto, default false)
//   2. a community_member_display row    (the member's own choice; ABSENCE is
//                                         the default, which is why the
//                                         invitation card can promise the off
//                                         state honestly)
//   3. the viewer satisfies its scope    ('public' always, 'friends' only to an
//                                         accepted friend)
//
// 🔴 A CLIENT FILTERING A LIST IT WAS ALREADY HANDED HAS ALREADY BEEN HANDED IT
// -- the same reason the discovery filter had to move inside
// `discoverable_members` (CA_0749) rather than stay a client `.not(...)`.
//
// ⛔ AND DO NOT "FIX" useProfileSlices. It reads another member's slice_members,
// gets zero rows, and that is what keeps membership off profiles today. The
// display path is this DEFINER, never a relaxed policy.

check(
  122,
  'effective display is evaluated server-side, by all three terms',
  (() => {
    let sql = ''
    try {
      sql = readFileSync(
        new URL('../supabase/migrations/20261230000700_member_display_and_settings.sql', import.meta.url),
        'utf8',
      ).replace(/^\s*--.*$/gm, '')
    } catch {
      return false
    }
    const fn = sql.split(/CREATE OR REPLACE FUNCTION/).slice(1)
      .find((b) => /^\s*civic_spaces\.profile_communities\b/.test(b)) ?? ''
    let client = ''
    try {
      client = readFileSync(new URL('../src/hooks/useProfileCommunities.ts', import.meta.url), 'utf8')
    } catch { /* absent reads as empty and fails below */ }
    return (
      /allow_member_display/.test(fn) &&
      /community_member_display/.test(fn) &&
      /friendships/.test(fn) &&
      /profile_communities/.test(client) &&
      // The client must not read the display table directly — that is the
      // "handed the list, then filtered it" shape.
      !/\.from\(\s*['"]community_member_display/.test(client)
    )
  })(),
  'one member must not be able to out a group. All three terms, on the server,\n' +
    '          in one function -- a client that receives the row has already received it.',
)

// ── 123  Every action_log action has a sentence a member can read ───────────
//
// 🔴 A NEW ACTION IS SILENT AT A MEMBER. `historyLine`'s default branch returns
// "A moderation action was recorded" -- correct as a floor, useless as a report
// -- so widening the action CHECK and forgetting the sentence leaves a
// community's History affirming that SOMETHING happened and naming nothing. The
// surface whose whole job is scrutiny degrades to a row count, and nothing goes
// red.
//
// This is assertion 110's shape pointed at the History instead of the bell: 110
// pins every notification type to a render branch AND a tap destination; this
// pins every action value to a sentence. The History has no tap destination, so
// there is only the one half.
//
// 🔑 THE `>= 10` TERM IS THE CONTROL AND IT IS NOT PADDING. A parse that found
// nothing -- a renamed constraint, a reformatted CHECK, a file moved -- would
// satisfy "every action has a sentence" vacuously and go on passing forever.
// That is guard 92's two-spellings failure and guard 99's two-filename
// allowlist, and the only thing that catches it is a floor under the count.

{
  // 🔴 EVERY MIGRATION, NOT A LIST OF FILENAMES — guard 99's lesson, 900 lines
  //    above in this same file, applied here because the first version of THIS
  //    guard named two of them. Measured 2026-12-30: with the list, a scratch
  //    migration adding `scratch_probe_action` with no sentence left 123 GREEN.
  //    The `>= 10` floor cannot catch that, because the stale last-definition
  //    still parses to eleven.
  const dir = new URL('../supabase/migrations/', import.meta.url)
  const sql = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => {
      try {
        return readFileSync(new URL(f, dir), 'utf8')
      } catch {
        return ''
      }
    })
    .join('\n')
    .replace(/^\s*--.*$/gm, '')

  // 🔴 THE LAST DEFINITION WINS, in file order, because a later migration DROPs
  // the constraint and re-adds it. Reading the first would assert about a
  // constraint that is no longer on the table.
  const blocks = [...sql.matchAll(/ADD CONSTRAINT action_log_action_check\s+CHECK\s*\(\s*action IN \(([\s\S]*?)\)\s*\)/g)]
  const last = blocks.length ? blocks[blocks.length - 1][1] : ''
  const actions = [...last.matchAll(/'([a-z_]+)'/g)].map((m) => m[1])

  let history = ''
  try {
    history = readFileSync(new URL('../src/lib/communityHistory.ts', import.meta.url), 'utf8')
  } catch { /* absent reads as empty and fails below */ }

  // 🔴 FOUR ACTIONS CANNOT REACH THIS SURFACE, and they are LISTED rather than
  // inferred -- 110's TERMINAL rule, for the same reason: a rule ("anything
  // older than plan 3") readmits the next one silently. `mod_action` writes
  // these four and does NOT write `community_id`, and `community_history`
  // selects `WHERE al.community_id = p_community_id`, so such a row is not in
  // any community's History to be rendered. Giving them sentences would put
  // four dead branches in a file whose every branch is otherwise load-bearing.
  const MOD_ACTION_ONLY = ['remove', 'dismiss', 'warn', 'suspend']

  // ...AND THE PREMISE IS CHECKED, because it is the whole of the exclusion. If
  // mod_action ever starts carrying community_id, those rows appear in a
  // community's History the same day and this list becomes four silent
  // fall-throughs on the platform's own removals.
  // The LAST mod_action definition across every migration, for the same reason:
  // naming the file that holds it today is naming the file that held it today.
  const modBodies = sql.split(/CREATE OR REPLACE FUNCTION/).slice(1)
    .filter((b) => /^\s*civic_spaces\.mod_action\b/.test(b))
  const modAction = modBodies.length ? modBodies[modBodies.length - 1] : ''
  const modInsert = modAction.match(/INSERT INTO civic_spaces\.action_log\s*\(([^)]*)\)/)?.[1] ?? ''
  const premiseHolds = modInsert.length > 0 && !/community_id/.test(modInsert)

  const unrendered = actions
    .filter((a) => !MOD_ACTION_ONLY.includes(a))
    .filter((a) => !history.includes(`case '${a}':`))

  check(
    123,
    `every action_log action that can reach a community's History has a sentence (${actions.length} declared, ${MOD_ACTION_ONLY.length} excluded)`,
    actions.length >= 10 && unrendered.length === 0 && premiseHolds,
    `${unrendered.length ? `NO SENTENCE: ${unrendered.join(', ')}\n          ` : ''}` +
      `${actions.length < 10 ? `PARSED ONLY ${actions.length} actions — the CHECK was not found where this looks\n          ` : ''}` +
      `${premiseHolds ? '' : `mod_action's action_log INSERT now reads (${modInsert.trim() || 'NOT FOUND'}) —\n          the four excluded actions can reach a community History and need sentences\n          `}` +
      'historyLine falls through to "A moderation action was recorded", so a member\n' +
      '          reading their community\'s History is told something happened and not what.',
  )
}

// ── 124  The appeal read is logged BEFORE it answers, and stays narrow ──────
//
// 🔴 THE ORDER IS THE WHOLE OF THE ACCOUNTABILITY. A client that abandons the
// request mid-stream has still left the trace, which is what makes the reach
// legitimate rather than merely available — the rule the four admin mirrors
// already follow. Logging after the rows means a moderator who closes the tab
// read a removed post and the community was never told.
//
// 🔴 AND THE TWO SCOPE TERMS, because losing either one quietly turns this into
// a different function:
//   - `'pending'`: without it, appeal_read_post is a permanent reader of every
//     post ever removed, which is admin reach wearing an appeal's name.
//   - `'community_remove_post'`: without it, a member-removal appeal reaches
//     `target_id::uuid` on a user id.
//   - NO PER-DAY COLLAPSE: `get_mod_queue` writes its `queue_read` row inside
//     `IF NOT EXISTS (SELECT 1 FROM … action_log … created_at >= date_trunc('day'…))`,
//     and inheriting that here would hide a SECOND moderator reading the same
//     evidence.
//
// ⚠ THE COLLAPSE TERM NAMES WHAT IT FORBIDS, and the first version did not. It
//   read `!/IF NOT EXISTS/`, which is the collapse's spelling rather than the
//   collapse — so it went red on the existence check that stops a read of a
//   DELETED post being recorded as a read, a fix the 20-03 review asked for. A
//   guard that forbids a syntax instead of a behaviour blocks the next correct
//   change and teaches the reader to loosen it.

check(
  124,
  'appeal_read_post logs before it returns, and stays scoped to one pending post appeal',
  (() => {
    let sql = ''
    try {
      sql = readFileSync(
        new URL('../supabase/migrations/20261230000800_appeal_read.sql', import.meta.url),
        'utf8',
      ).replace(/^\s*--.*$/gm, '')
    } catch {
      return false
    }
    const fn = sql.split(/CREATE OR REPLACE FUNCTION/).slice(1)
      .find((b) => /^\s*civic_spaces\.appeal_read_post\b/.test(b)) ?? ''
    const insertAt = fn.search(/INSERT INTO civic_spaces\.action_log/)
    const returnAt = fn.search(/RETURN QUERY/)
    return (
      insertAt > -1 &&
      returnAt > -1 &&
      insertAt < returnAt &&
      /'appeal_read'/.test(fn) &&
      /'pending'/.test(fn) &&
      /'community_remove_post'/.test(fn) &&
      !/date_trunc/i.test(fn) &&
      !/IF NOT EXISTS\s*\(\s*SELECT\s+1\s+FROM\s+civic_spaces\.action_log/i.test(fn)
    )
  })(),
  'the trace is what makes the reach legitimate, so it is written first and\n' +
    '          unconditionally. A read logged after the rows is a read a closed tab erases.',
)

// ── 125  A read is a PRESS, never a render ──────────────────────────────────
//
// 🔴 THE HOOK MUST BE A MUTATION. A query refetches on window focus, on
// remount, and on every cache miss — so `appeal_read_post`, which writes a trail
// row unconditionally, would record reads nobody made. The community's History
// would then say "Empowered.vote read a removed post while deciding an appeal"
// about a tab somebody left open, and the sentence we put in front of a member
// would be false. There is no way to tell the two apart afterwards: the rows are
// identical.
//
// 🔑 AND THE FIXTURE IS KEYED BY THE APPEAL ID. `MOCK_APPEAL_EVIDENCE[appealId]`
// cannot answer for an id it does not hold, which is the deferred minor from
// plan 3 fixed at the source: useModerationAction's fixture branch ignores its
// argument, which is why the harness could not see a finding the review did.

check(
  125,
  'the appeal-evidence hook is a mutation, and its fixture answers by id',
  (() => {
    let src = ''
    try {
      src = readFileSync(new URL('../src/hooks/useAppealEvidence.ts', import.meta.url), 'utf8')
    } catch {
      return false
    }
    return (
      /useMutation/.test(src) &&
      !/useQuery/.test(src) &&
      /appeal_read_post/.test(src) &&
      /MOCK_APPEAL_EVIDENCE\[/.test(src)
    )
  })(),
  'src/hooks/useAppealEvidence.ts must call useMutation (never useQuery), call\n' +
    '          appeal_read_post, and look its fixture up BY appeal id. A query would log\n' +
    '          reads nobody made, into the one surface whose job is to be trusted.',
)

// ── 126  A name the sentence does not paint is not SENT ─────────────────────
//
// 🔴 `communityHistory.ts`'s header already says it: "a client that receives a
// name and declines to paint it has already leaked it to anyone with a network
// tab." 115 pins the sentences; this pins the payload underneath them, which is
// the half that can be true while the other is false.
//
// `historyLine` paints `actorName` in exactly two branches — the two
// `community_remove_*` actions, where the actor is the community's OWN
// moderator and naming them is the point. Every other action speaks
// institutionally ("Empowered.vote…", "An Empowered.vote administrator…")
// because the responsibility is the platform's, not one employee's. Sending the
// employee's display name beside that sentence tells a community which named EV
// staffer acted inside it, to anyone who opens the Network tab — including the
// moderator whose removal was just overruled.
//
// 🔑 THE SUPER-ADMIN TRAIL IS UNAFFECTED, and that is the shape to keep:
// `admin_action_trail` is a different function, ungrouped and named, for the
// people who are accountable for the reach. The community's History is the
// member-facing surface, and it speaks for the institution.

check(
  126,
  'community_history sends the actor name only for the actions whose sentence paints it',
  (() => {
    // 🔴 READ THE LAST MIGRATION THAT DEFINES IT, NOT A FILENAME. This assertion
    //    named `20261230000300` until 2026-12-31, and that is how it went green
    //    on a repository whose PRODUCTION still leaked: the 20-03 review fixed
    //    the projection by EDITING that already-applied file, which can never
    //    run again, so the guard read a correction that no database would ever
    //    see. The correction now lives in `20261230000810`, and pinning a guard
    //    to the file a fix happened to land in is the same class of mistake as
    //    guard 99's two-filename allowlist. Postgres keeps whichever definition
    //    ran LAST, so that is the one to read — and this also goes red if a
    //    later migration quietly puts the unconditional name back.
    const migDir126 = new URL('../supabase/migrations/', import.meta.url)
    let fn = ''
    let definedIn = 0
    for (const file of readdirSync(migDir126).filter((f) => f.endsWith('.sql')).sort()) {
      let sql = ''
      try {
        sql = readFileSync(new URL(file, migDir126), 'utf8').replace(/^\s*--.*$/gm, '')
      } catch {
        continue
      }
      const body = sql.split(/CREATE OR REPLACE FUNCTION/).slice(1)
        .find((b) => /^\s*civic_spaces\.community_history\b/.test(b))
      if (body) {
        fn = body
        definedIn += 1
      }
    }
    // A zero here would pass the checks below vacuously if they were written
    // the other way round; say so explicitly instead.
    if (!definedIn) return false
    const at = fn.indexOf('ap.display_name')
    if (at < 0) return false
    // The 400 characters before the projection must be the CASE that restricts
    // it, naming both actions whose sentence carries a name.
    const before = fn.slice(Math.max(0, at - 400), at)
    return (
      /CASE/.test(before) &&
      /'community_remove_member'/.test(before) &&
      /'community_remove_post'/.test(before)
    )
  })(),
  'the actor name is projected unconditionally, so every member of the community\n' +
    '          receives the display name of the Empowered.vote moderator behind a sentence\n' +
    '          that deliberately says only "Empowered.vote".',
)

// ── Result ───────────────────────────────────────────────────────────────────

console.log(`\n${passed} PASS, ${failed} FAIL`)
process.exit(failed === 0 ? 0 : 1)
