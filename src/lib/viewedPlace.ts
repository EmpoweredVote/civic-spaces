/**
 * The one thing that remembers which place a visitor is looking at.
 *
 * 🔴 It stores GEOIDS AND NOTHING ELSE. D-13: the typed string is never
 * persisted, never logged by us, and never rendered back. `ResolvedPlace` has
 * no name field at all (see `placeResolve.ts`), so there is structurally
 * nothing else here to store — the display name is resolved from the geoid by
 * `geoNames.ts`, offline. `scripts/check-place-resolve.mjs` asserts that the
 * serialised value contains none of a sample input string.
 *
 * 🔴 Session scope, not local. The choice should not outlive the window —
 * `cs_dev_place` sets that precedent and states the same reason — and the
 * stored half is load-bearing rather than a convenience: wouter drops the query
 * string the moment it navigates to `/post/:postId`, so a visited place that
 * lived only in the URL would evaporate the first time somebody followed a
 * thread link.
 *
 * 🔴 Every `sessionStorage` access is wrapped. A private window throws on the
 * first touch, and the privacy-minded visitor this phase is written for is the
 * one most likely to be in one. `useAuth.ts:100` is the repo's existing
 * instance of that bug (deferred item 9 of Phase 16); do not add a second. A
 * blocked write means the place does not survive navigation — degraded, never
 * broken.
 *
 * No React imports, deliberately: `AppShell` and `useSiblingSlices` both import
 * this and a React dependency here would make that a cycle. The only import is
 * `import type`, erased at build, so `node --experimental-strip-types` runs
 * these functions rather than a transcription of them.
 */

import type { ResolvedPlace } from './placeResolve'

const VIEWED_PLACE_KEY = 'cs_viewed_place'

/**
 * The id a visited place's slice carries on screen.
 *
 * 🔴 It is NEVER a `slices.id`, and the shape is chosen so a leak is LOUD. A
 * real id is a UUID; this is `place:<sliceType>:<geoid>`. Phase 17 makes no
 * Supabase request for a visited place — every grant is `TO authenticated` so an
 * observer reads nothing, and `posts_select_sibling_slice` joins on geoid so a
 * signed-in member reads nothing in another city either — and if one were ever
 * built from this, PostgREST fails visibly on a non-UUID rather than answering
 * zero rows that read as "nobody has said anything here".
 *
 * 🔴 It is deliberately NOT a `mock-` id. `isMockSliceId` routes to the
 * FIXTURES, and routing a real place there would show a stranger invented shards
 * and invented conversations about their own city — the "a real answer for the
 * wrong place" failure with the fixture switch flipped to produce it.
 *
 * 🔴 `canWriteIn()` never matches it, because `ownedSliceIds` holds real ids
 * only. That is the same reasoning `devMockData.ts` states for its reserved user
 * ids — *the id itself is the safety boundary, not an environment check* — moved
 * from user ids, where it would have UNLOCKED fixtures, to slice ids, where it
 * locks a query out.
 *
 * 🔴 Both halves live HERE rather than in `AppShell`. `AppShell` imports
 * `useSiblingSlices`, so a hook importing the predicate back out of `AppShell`
 * is a cycle — and the executor meets a cycle as a confusing runtime
 * `undefined`, not as a build error. This module already owns the place concept,
 * has no React imports, and is imported by both. One file defines the format;
 * nobody else constructs or parses it.
 */
const PLACE_SENTINEL_PREFIX = 'place:'

/** `place:<sliceType>:<geoid>` — the only constructor. */
export function placeSentinelId(sliceType: string, geoid: string): string {
  return `${PLACE_SENTINEL_PREFIX}${sliceType}:${geoid}`
}

/** Is this id a visited place standing in for a slice row that may not exist? */
export function isPlaceSentinelId(id: string): boolean {
  return id.startsWith(PLACE_SENTINEL_PREFIX)
}

function storage(): Storage | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

/**
 * Is this parsed JSON a `ResolvedPlace`, field by field?
 *
 * A corrupt or stale entry must cost nothing — `parseDraftKey` is the pattern,
 * returning null on a value it does not recognise rather than throwing inside a
 * render. Every field is re-checked against its FIPS shape, so an entry written
 * by an older build, or hand-edited, or truncated, is dropped rather than
 * handed to a query as if it named somewhere.
 */
function parseViewedPlace(raw: unknown): ResolvedPlace | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const value = raw as Record<string, unknown>

  const city = value['city']
  if (city !== null && (typeof city !== 'string' || !/^\d{7}$/.test(city))) return null

  const county = value['county']
  if (county !== null && (typeof county !== 'string' || !/^\d{5}$/.test(county))) return null

  const state = value['state']
  if (typeof state !== 'string' || !/^\d{2}$/.test(state)) return null

  if (value['nation'] !== 'US') return null
  if (value['unified'] !== 'UNIFIED') return null

  // Rebuilt field by field rather than returned as-is, so an entry carrying an
  // extra key — a name somebody added in a later build, say — cannot reach a
  // consumer through this door either.
  return { city, county, state, nation: 'US', unified: 'UNIFIED' }
}

/**
 * The visited place for this window, or null if there is none, the storage is
 * blocked, or what is stored is not a place.
 *
 * A value that fails validation is removed on the way out: leaving it would
 * mean re-parsing and re-rejecting it on every read for the life of the window.
 */
export function readViewedPlace(): ResolvedPlace | null {
  const store = storage()
  if (!store) return null

  let raw: string | null = null
  try {
    raw = store.getItem(VIEWED_PLACE_KEY)
  } catch {
    return null
  }
  if (raw === null) return null

  let parsed: unknown = null
  try {
    parsed = JSON.parse(raw)
  } catch {
    parsed = null
  }

  const place = parseViewedPlace(parsed)
  if (!place) {
    try {
      store.removeItem(VIEWED_PLACE_KEY)
    } catch {
      /* blocked — the bad entry simply stays and keeps reading as null */
    }
    return null
  }
  return place
}

/** Remember a visited place for this window, or forget the one it had. */
export function writeViewedPlace(place: ResolvedPlace | null): void {
  const store = storage()
  if (!store) return

  if (place === null) {
    try {
      store.removeItem(VIEWED_PLACE_KEY)
    } catch {
      /* blocked — nothing was ever written, so there is nothing to clear */
    }
    return
  }

  // Serialised field by field, for the same reason parseViewedPlace rebuilds
  // its result: whatever the caller hands over, only these five geoid-shaped
  // values are ever written.
  const payload: ResolvedPlace = {
    city: place.city,
    county: place.county,
    state: place.state,
    nation: 'US',
    unified: 'UNIFIED',
  }
  try {
    store.setItem(VIEWED_PLACE_KEY, JSON.stringify(payload))
  } catch {
    /* private window, or quota — the place just does not survive navigation */
  }
}

/** Exported for the check, so the key it asserts on cannot drift from this one. */
export const VIEWED_PLACE_STORAGE_KEY = VIEWED_PLACE_KEY

/**
 * The place a PUBLIC post lives in, derived from its own slice — Phase 18-03.
 *
 * A `/post/:postId` deep link arrives with no place at all, and a signed-out
 * visitor has no slices to resolve it against. `get_public_post` answers with the
 * post's `slice_type` and `geoid`, and that is all there is to work from.
 *
 * 🔴 It returns NULL for federal and unified, and that is an honest answer rather
 * than a gap papered over. Census geoids nest, so a city or county geoid carries
 * its state in the first two characters and a state geoid IS the state — those
 * three can each name a real place. `federal|US` and `unified|` name no state and
 * never will, so there is nothing to put in `ResolvedPlace.state`, which is not
 * nullable. Inventing one would seat a visitor in a state at random, which is the
 * "a real answer for the wrong place" failure this module already warns about.
 * The caller decides what to do with null; it must not fabricate.
 *
 * 🔴 `city` and `county` are left null where they are not known, which is the
 * documented meaning of null here — an answer, not a failure. A link to a city
 * post does not tell us the county, and guessing is how a visitor ends up reading
 * the wrong county's agenda.
 *
 * Still geoids and nothing else (D-13): the display name comes from geoNames.ts.
 */
export function placeForPublicPost(sliceType: string, geoid: string): ResolvedPlace | null {
  if (sliceType === 'city') {
    return { city: geoid, county: null, state: geoid.slice(0, 2), nation: 'US', unified: 'UNIFIED' }
  }
  if (sliceType === 'county') {
    return { city: null, county: geoid, state: geoid.slice(0, 2), nation: 'US', unified: 'UNIFIED' }
  }
  if (sliceType === 'state') {
    return { city: null, county: null, state: geoid, nation: 'US', unified: 'UNIFIED' }
  }
  return null
}

/**
 * The two public slice types that name no place — the NATIONAL SPACE.
 *
 * 🔴 Its own constant, deliberately not derived from `PUBLIC_SLICE_TYPES` minus
 * the geographic three. It is the complement of a *geography* question ("does
 * this slice type name somewhere a `ResolvedPlace` can hold?"), not of a
 * *visibility* one, and the two are equal today by coincidence: a future public
 * slice type that names no place would have to be added here on purpose, and a
 * derived set would have swept it in silently. `splitting` makes the same
 * argument for its own list in 19-01.
 *
 * 🔴 `volunteer` is absent and must stay absent. It is members-only to read at
 * all (D-28), so it never reaches this module through the public path — and if
 * it ever did, admitting it here would open a members-only conversation to a
 * signed-out visitor. Unknown types are not national either; both fall through
 * to `unavailable`, which is the fail-closed direction.
 */
export const PLACELESS_PUBLIC_SLICE_TYPES = ['federal', 'unified'] as const

export type PlacelessSliceType = (typeof PLACELESS_PUBLIC_SLICE_TYPES)[number]

/** Is this a PUBLIC slice type that names no place? Unknown types are not. */
export function isPlacelessPublicSliceType(t: string): t is PlacelessSliceType {
  return (PLACELESS_PUBLIC_SLICE_TYPES as readonly string[]).includes(t)
}

/**
 * Where a signed-out visitor following a public `/post/:postId` link should be
 * taken — the whole decision, as one pure function.
 *
 * 🔴 It exists because the caller's two outcomes were a place or a DEAD END, and
 * the dead end was wrong. `placeForPublicPost` correctly refuses to invent a
 * state for `federal|US` and `unified|`; the shell then read that null as "you
 * cannot read this" and sent the visitor away with *"sign in to read it"* — a
 * door in front of an open room, about a post `get_public_post` had already
 * handed them. `federal` and `unified` are two of the five public slice types
 * (`PUBLIC_SLICE_TYPES`), so anon may read them; what they lack is a PLACE, and
 * the national space does not need one. `placeSlices` has always emitted a
 * federal and a unified sentinel for every place, so the shell could already
 * render this view — it simply had no way to reach it without a place first.
 *
 * 🔴 Three outcomes, never two, and `unavailable` is the default. A slice type
 * this does not recognise — a members-only one, or one that does not exist yet —
 * must not fall into `national` by being "not a place". That is the same
 * allowlist-not-denylist rule `anon-read` 3d states about author ids, in the
 * direction where a mistake is readable by anybody.
 */
export type PublicPostDestination =
  | { kind: 'place'; place: ResolvedPlace }
  | { kind: 'national'; sliceType: PlacelessSliceType }
  | { kind: 'unavailable' }

export function destinationForPublicPost(sliceType: string, geoid: string): PublicPostDestination {
  const place = placeForPublicPost(sliceType, geoid)
  if (place) return { kind: 'place', place }
  if (isPlacelessPublicSliceType(sliceType)) return { kind: 'national', sliceType }
  return { kind: 'unavailable' }
}

// ── The national space, remembered for the window ────────────────────────────

const NATIONAL_SPACE_KEY = 'cs_viewed_national'

/**
 * The national space is remembered for exactly the reason a visited place is,
 * and in the same storage with the same scope: **wouter drops the query string
 * the moment it navigates to `/post/:postId`**, and a visitor who arrives on a
 * national thread and then walks out to the National feed is on `/`, where
 * nothing in the URL says where they are. Without this a reload drops them back
 * on the welcome screen mid-read.
 *
 * 🔴 It holds a SLICE TYPE and nothing else — one of two literals, re-checked on
 * the way out. There is no geoid here and nothing derived from anything the
 * visitor typed, so D-13 has nothing to bite on; the validation is for the same
 * reason `parseViewedPlace` has it, which is that a stale or hand-edited entry
 * must cost nothing rather than reach a consumer as if it named something.
 *
 * 🔴 It is MUTUALLY EXCLUSIVE with `cs_viewed_place`, and AppShell is what keeps
 * it so — every entry point clears the other. Two scopes set at once would make
 * `onScreenSlices` answer from whichever branch was read first, which is the
 * "two states, two meanings" hazard `viewedPlace`'s own header raises about
 * `viewingSlices`.
 */
export function readViewedNationalSpace(): PlacelessSliceType | null {
  const store = storage()
  if (!store) return null

  let raw: string | null = null
  try {
    raw = store.getItem(NATIONAL_SPACE_KEY)
  } catch {
    return null
  }
  if (raw === null) return null
  if (isPlacelessPublicSliceType(raw)) return raw

  try {
    store.removeItem(NATIONAL_SPACE_KEY)
  } catch {
    /* blocked — the bad entry stays and keeps reading as null */
  }
  return null
}

/** Remember the national space for this window, or forget it. */
export function writeViewedNationalSpace(sliceType: PlacelessSliceType | null): void {
  const store = storage()
  if (!store) return

  try {
    if (sliceType === null) store.removeItem(NATIONAL_SPACE_KEY)
    else store.setItem(NATIONAL_SPACE_KEY, sliceType)
  } catch {
    /* private window, or quota — the scope just does not survive navigation */
  }
}

/** Exported for the check, so the key it asserts on cannot drift from this one. */
export const NATIONAL_SPACE_STORAGE_KEY = NATIONAL_SPACE_KEY
