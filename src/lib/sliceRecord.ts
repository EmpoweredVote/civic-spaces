import type { SliceType, SliceInfo } from '../types/database'

/**
 * Turn the `slices` rows a member belongs to into the record the shell reads.
 *
 * 🔴 NO RUNTIME IMPORTS HERE. `scripts/check-write-access.mjs` loads this module
 * through `node --experimental-strip-types`; `useAllSlices.ts` cannot be loaded
 * that way because it pulls in the Supabase client, which reads `import.meta.env`
 * at module scope. The mapping lives here so the guard asserts on the shipped
 * code rather than on a transcription of it.
 *
 * 🔴 THE RECORD IS KEYED BY SLICE TYPE, so it can hold at most one row per type.
 * Communities are therefore SKIPPED: two of them would collapse into one slot and
 * the second would disappear with no error. They are an array, from
 * `useCommunities`.
 *
 * That exclusion is also the C10 fix. `hasJurisdiction` here is what AppShell
 * hands `useEnsureSlices`, and it decides whether /assign is ever called. A
 * member whose only membership is a community must still read as unplaced, or
 * they never get a federal or unified row and sit on <LocationPrompt /> with
 * their community on the far side of it.
 */
export interface SliceRow {
  id: string
  slice_type: string
  geoid: string
  current_member_count: number
  sibling_index: number
  photo_url?: string | null
}

export function buildSliceRecord(rows: readonly SliceRow[]): {
  slices: Partial<Record<SliceType, SliceInfo>>
  /**
   * EVERY slice the member holds, keyed by slice id — communities included. This is
   * how a community's feed finds its slice: `communities.slice_id` is an id, and the
   * type-keyed record above cannot answer by id. Nothing reads this to decide whether
   * a member has been PLACED; that is `hasJurisdiction` and only ever that.
   */
  slicesById: Partial<Record<string, SliceInfo>>
  hasJurisdiction: boolean
} {
  const slices: Partial<Record<SliceType, SliceInfo>> = {}
  const slicesById: Partial<Record<string, SliceInfo>> = {}

  for (const row of rows) {
    const sliceType = row.slice_type as SliceType
    const info: SliceInfo = {
      id: row.id,
      sliceType,
      geoid: row.geoid,
      memberCount: row.current_member_count,
      siblingIndex: row.sibling_index,
      photoUrl: row.photo_url ?? null,
    }
    slicesById[row.id] = info
    if (sliceType === 'community') continue
    slices[sliceType] = info
  }

  // Federal is assigned to everyone with a valid jurisdiction, so it is the one
  // key that answers "has this member been placed at all".
  return { slices, slicesById, hasJurisdiction: !!slices['federal'] }
}
