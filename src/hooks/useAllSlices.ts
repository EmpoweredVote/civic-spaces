import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import type { SliceType, SliceInfo } from '../types/database'
import { buildSliceRecord } from '../lib/sliceRecord'
import { isSyntheticUserId, MOCK_SLICES, MOCK_SLICES_BY_ID } from '../lib/devMockData'

interface UseAllSlicesResult {
  slices: Partial<Record<SliceType, SliceInfo>>
  /** Every slice the member holds, keyed by id — the only way to reach a community's. */
  slicesById: Partial<Record<string, SliceInfo>>
  hasJurisdiction: boolean
  isLoading: boolean
  /** The slices query FAILED, as distinct from "this member holds none". */
  isError: boolean
}

async function fetchAllSlicesData(userId: string): Promise<{
  slices: Partial<Record<SliceType, SliceInfo>>
  slicesById: Partial<Record<string, SliceInfo>>
  hasJurisdiction: boolean
}> {
  try {
    // Step 1: Get all slice_ids this user belongs to
    const { data: memberships, error: memberError } = await supabase
      .schema('civic_spaces')
      .from('slice_members')
      .select('slice_id')
      .eq('user_id', userId)

    if (memberError) throw memberError

    if (!memberships || memberships.length === 0) {
      return isSyntheticUserId(userId)
        ? { slices: MOCK_SLICES, slicesById: MOCK_SLICES_BY_ID, hasJurisdiction: true }
        : { slices: {}, slicesById: {}, hasJurisdiction: false }
    }

    const sliceIds = memberships.map((m) => m.slice_id)

    // Step 2: Find all slices the user belongs to (all types, not filtered)
    const { data: sliceRows, error: sliceError } = await supabase
      .schema('civic_spaces')
      .from('slices')
      .select('id, slice_type, geoid, current_member_count, sibling_index, photo_url')
      .in('id', sliceIds)

    if (sliceError) throw sliceError

    /**
     * 🔴 The mapping lives in `src/lib/sliceRecord.ts`, not here, so the guard can
     * load it: this module imports the Supabase client, which reads
     * `import.meta.env` at module scope and cannot be run under Node's type
     * stripping. `buildSliceRecord` SKIPS communities — the record is keyed by
     * slice type, so two of them would collapse into one slot, and a community
     * counting as "placed" is C10.
     */
    return buildSliceRecord(sliceRows ?? [])
  } catch (err) {
    // A synthetic (never-real) user id's request can fail auth outright
    // (not just return zero rows) — fall back to fixture slices. The id
    // itself is the safety boundary: a real Supabase user id can never
    // collide with these reserved strings, so this is safe in production
    // too, and never overrides a real user's real data.
    if (isSyntheticUserId(userId)) {
      return { slices: MOCK_SLICES, slicesById: MOCK_SLICES_BY_ID, hasJurisdiction: true }
    }
    throw err
  }
}

export function useAllSlices(userId: string | null): UseAllSlicesResult {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['all-slices', userId],
    queryFn: () => fetchAllSlicesData(userId!),
    enabled: !!userId,
  })

  return {
    slices: data?.slices ?? {},
    slicesById: data?.slicesById ?? {},
    hasJurisdiction: data?.hasJurisdiction ?? false,
    isLoading,
    /**
     * 🔴 Exposed because an empty `slices` has two causes that mean opposite things,
     * and callers were reading the one that is indistinguishable. `{}` means "this
     * member holds nothing" OR "the query failed" — and after `retry: 1` gives up,
     * `isLoading` is false for both. Phase 18 made that difference matter: a member
     * whose slices failed to load and is treated as holding none reads their OWN
     * city through the public path, as a stranger to their own neighbours.
     */
    isError,
  }
}
