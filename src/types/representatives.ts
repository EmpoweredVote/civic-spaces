// NOTE: The `party` field intentionally omitted from this type — anti-partisan policy.
export interface PoliticianFlatRecord {
  id: string
  full_name: string
  office_title: string
  photo_origin_url: string
  district_type: string
  government_type: string
  is_vacant: boolean
  is_elected: boolean | null
  images: Array<{
    id: string
    url: string
    type: string
    photo_license: string
    focal_point: string | null
  }>
}

/**
 * 🔴 ORDER IS BY ROLE, NOT BY `district_type` — and that distinction is the whole
 * point of this file. `district_type` is a LEVEL of government, not a branch.
 * Los Angeles proves it: `LOCAL_EXEC` there holds FOUR people — Mayor, City
 * Attorney, City Controller, City Clerk — and ranking by `district_type` alone
 * put all four above every one of the 20 council members, in whatever order the
 * API happened to return them. On 2026-12-10 that surfaced as City Attorney
 * Hydee Feldstein Soto rendered first and tagged "Primary", because the chip was
 * `find(d => d.district_type === 'LOCAL_EXEC')` — the first row of a four-row
 * group, not the chief executive. The same lookup returned the Mayor for a
 * different caller the same day, so the bug was nondeterministic, not constant.
 *
 * The bands below are Chris's ruling of 2026-12-10: chief executive first, then
 * the legislature, then everyone else.
 *
 * 🔴 An unrecognised title falls to ROLE_OTHER, never out of the list. A person
 * we cannot classify sorts last; they do not vanish. Exclusions are a separate,
 * explicit decision — see `isExcludedFromSidebar`.
 */
export const ROLE_CHIEF_EXECUTIVE = 0
export const ROLE_DEPUTY_EXECUTIVE = 1
export const ROLE_LEGISLATIVE = 2
export const ROLE_OTHER = 3

const LEGISLATIVE_DISTRICT_TYPES = new Set([
  'NATIONAL_UPPER',
  'NATIONAL_LOWER',
  'STATE_UPPER',
  'STATE_LOWER',
])

/**
 * Titles that mean "member of an elected deliberative body" at the county or
 * municipal level, where `district_type` cannot tell us. Deliberately NOT
 * applied to STATE_EXEC, where "Commissioner of Insurance" is an executive
 * officer and not a legislator — those levels are settled by district_type
 * above.
 */
const LOCAL_LEGISLATIVE_TITLE =
  /\b(council|councilor|councillor|councilmember|alder(?:man|woman|person)?|supervisor|commissioner|freeholder|selectman|selectperson|selectboard|chair(?:man|woman|person)?)\b/i

/**
 * Which band a person sorts into. Deputies are tested BEFORE their principals,
 * because "Lieutenant Governor" contains "Governor" and "Vice President"
 * contains "President".
 */
export function roleRank(rep: PoliticianFlatRecord): number {
  const t = rep.office_title.toLowerCase()
  const dt = rep.district_type

  if (/\bvice president\b/.test(t)) return ROLE_DEPUTY_EXECUTIVE
  if (/\blieutenant governor\b|\blt\.? governor\b/.test(t)) return ROLE_DEPUTY_EXECUTIVE
  if (/\b(?:vice|deputy) mayor\b/.test(t)) return ROLE_DEPUTY_EXECUTIVE

  if (dt === 'NATIONAL_EXEC' && /\bpresident\b/.test(t)) return ROLE_CHIEF_EXECUTIVE
  if (dt === 'STATE_EXEC' && /\bgovernor\b/.test(t)) return ROLE_CHIEF_EXECUTIVE
  if (/\bmayor\b/.test(t)) return ROLE_CHIEF_EXECUTIVE
  // "Village President" (IL), "Town President", "County Executive" / "County
  // Mayor" are chief executives under another name. Scoped to the local levels
  // so a US "President" cannot reach this line.
  if (
    (dt === 'LOCAL' || dt === 'LOCAL_EXEC' || dt === 'COUNTY') &&
    /\b(?:village|town|borough) president\b|\bcounty executive\b/.test(t)
  ) {
    return ROLE_CHIEF_EXECUTIVE
  }

  if (LEGISLATIVE_DISTRICT_TYPES.has(dt)) return ROLE_LEGISLATIVE
  if ((dt === 'COUNTY' || dt === 'LOCAL' || dt === 'LOCAL_EXEC') && LOCAL_LEGISLATIVE_TITLE.test(t)) {
    return ROLE_LEGISLATIVE
  }

  return ROLE_OTHER
}

/**
 * Boards that do not belong in the margin at all — Chris, 2026-12-10: "No school
 * boards or special district boards on the margin list. Or judges."
 *
 * School boards and judges are dropped by `TAB_DISTRICT_TYPES` (no tab lists
 * `SCHOOL`, `JUDICIAL` or `NATIONAL_JUDICIAL`). This catches the third kind,
 * which has no district_type of its own: special-district boards are filed under
 * `LOCAL` beside the city council. In Los Angeles County that is 69 water-district
 * "Director (Division N)" rows mixed into 236 council members, and
 * `government_type` cannot separate them — it reads `LOCAL` for both.
 *
 * 🔴 Narrow on purpose. It matches a title that is exactly a directorship, not
 * any title containing the word, so a hypothetical "Director of Public Safety"
 * on a council is untouched. If a special district turns up under a title this
 * misses, widen it HERE with the measurement that justified it — do not reach
 * for `is_elected`, which reads `true` for all 546 LOCAL rows in LA County and
 * cannot distinguish anything.
 */
export function isExcludedFromSidebar(rep: PoliticianFlatRecord): boolean {
  if (rep.district_type !== 'LOCAL') return false
  return /^director\b/i.test(rep.office_title.trim())
}

export const BRANCH_ORDER: Record<string, number> = {
  // Federal: executive → legislative → judicial
  NATIONAL_EXEC: 0,
  NATIONAL_UPPER: 1,
  NATIONAL_LOWER: 2,
  NATIONAL_JUDICIAL: 3,
  // State: executive → legislative → judicial
  STATE_EXEC: 10,
  STATE_UPPER: 11,
  STATE_LOWER: 12,
  JUDICIAL: 13,
  // Local
  LOCAL_EXEC: 20,
  COUNTY: 21,
  LOCAL: 22,
  SCHOOL: 23,
}

export function getRepPhoto(rep: PoliticianFlatRecord): string | null {
  return rep.images[0]?.url ?? (rep.photo_origin_url || null)
}

// district_types relevant to each slice tab. Omitting a tab key means "show all".
//
// 🔴 `SCHOOL` and `JUDICIAL` are absent BY DECISION, not by oversight — Chris,
// 2026-12-10: "No school boards or special district boards on the margin list.
// Or judges." Before that date the state tab listed every judge the API
// returned: 416 of them for Los Angeles, against 10 statewide officers and 19
// legislators. `NATIONAL_JUDICIAL` had already been dropped from the federal
// tab for the same reason. Adding either back puts a court roster in the margin.
const TAB_DISTRICT_TYPES: Record<string, string[]> = {
  city:      ['LOCAL', 'LOCAL_EXEC'],
  county:    ['COUNTY'],
  state:     ['STATE_EXEC', 'STATE_UPPER', 'STATE_LOWER'],
  federal:   ['NATIONAL_EXEC', 'NATIONAL_UPPER', 'NATIONAL_LOWER'],
  unified:   [],
  volunteer: [],
}

export function filterRepsByTab(reps: PoliticianFlatRecord[], tab: string): PoliticianFlatRecord[] {
  const allowed = TAB_DISTRICT_TYPES[tab]
  if (!allowed) return reps
  return reps.filter((r) => allowed.includes(r.district_type))
}

/**
 * The people the margin shows, in the order it shows them. One function so the
 * rules can be exercised from Node against real API payloads — this repo has no
 * test framework, and the old ordering lived inline in the widget where nothing
 * could reach it.
 *
 * Filtering, in order:
 *  - vacant seats (a vacancy is not a representative)
 *  - `NATIONAL_EXEC` that is not the President or Vice President — the API files
 *    all 26 cabinet secretaries under this type and they are appointed
 *  - `STATE_EXEC` that is not a known statewide ELECTED officer — the same type
 *    carries appointed agency heads and PUC commissioners. `is_elected` cannot
 *    be used for either: it reads `false` for elected officials and `true` for
 *    appointed city clerks.
 *  - special-district boards (`isExcludedFromSidebar`)
 *
 * Sorting: role band first, then the old `BRANCH_ORDER` as a tiebreak, which is
 * what keeps the U.S. Senate above the House and the State Senate above the
 * Assembly inside the legislative band. `Array.prototype.sort` is stable, so
 * within one band and one level the API's own order survives.
 */
export function sortRepsForSidebar(reps: PoliticianFlatRecord[]): PoliticianFlatRecord[] {
  return [...reps]
    .filter((rep) => {
      if (rep.is_vacant) return false
      if (isExcludedFromSidebar(rep)) return false
      if (rep.district_type === 'NATIONAL_EXEC') {
        return rep.office_title.toLowerCase().includes('president')
      }
      if (rep.district_type === 'STATE_EXEC') {
        const t = rep.office_title.toLowerCase()
        return (
          t.includes('governor') ||
          t.includes('attorney general') ||
          t.includes('secretary of state') ||
          t.includes('treasurer') ||
          t.includes('controller') ||
          t.includes('comptroller') ||
          t.includes('commissioner of insurance') ||
          t.includes('insurance commissioner') ||
          t.includes('superintendent') ||
          t.includes('equalization')
        )
      }
      return true
    })
    .sort((a, b) => {
      const roleA = roleRank(a)
      const roleB = roleRank(b)
      if (roleA !== roleB) return roleA - roleB

      const levelA = BRANCH_ORDER[a.district_type] ?? 99
      const levelB = BRANCH_ORDER[b.district_type] ?? 99
      if (levelA !== levelB) return levelA - levelB

      // Whoever presides over a body leads it — but only against their OWN
      // chamber. 🔴 This is deliberately below the level tiebreak: above it, a
      // Speaker of the House would outrank every Senator, because chairs are
      // compared across the whole legislative band and the band spans two
      // chambers. Senate-before-House is the older rule and it wins.
      if (roleA === ROLE_LEGISLATIVE) {
        const presides = (title: string) =>
          /\bchair(?:man|woman|person)?\b|\bspeaker\b|\bpresident pro tem(?:pore)?\b/i.test(title) ? 0 : 1
        return presides(a.office_title) - presides(b.office_title)
      }
      return 0
    })
}

/**
 * The official this civic space is most directly about: the chief executive of
 * the place itself. Null where there is none — Los Angeles COUNTY has no elected
 * executive (its CEO is appointed), and the honest answer there is no claim at
 * all rather than the first row of the list.
 *
 * 🔴 This replaced `find(r => r.district_type === 'LOCAL_EXEC')`, which returned
 * whichever of LA's four `LOCAL_EXEC` rows the API happened to put first and
 * printed "Discussions in this space are most directly connected to Hydee
 * Feldstein Soto, City Attorney" when that was the City Attorney. Scoped to the
 * municipal types so the chip's claim stays about the city, as it always was.
 */
export function findPrimaryRep(sortedReps: PoliticianFlatRecord[]): PoliticianFlatRecord | null {
  return (
    sortedReps.find(
      (r) =>
        (r.district_type === 'LOCAL_EXEC' || r.district_type === 'LOCAL') &&
        roleRank(r) === ROLE_CHIEF_EXECUTIVE,
    ) ?? null
  )
}
