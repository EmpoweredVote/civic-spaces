import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import type { CommunityInfo } from '../types/database'
import { isSyntheticUserId, MOCK_COMMUNITIES } from '../lib/devMockData'

interface UseCommunitiesResult {
  communities: CommunityInfo[]
  isLoading: boolean
}

/**
 * The communities this member belongs to, and which of them they moderate.
 *
 * 🔴 HOIST THIS TO `AppShell`, never call it inside `SliceFeedPanel`. Every feed
 * panel is mounted at once, so a hook called in one runs six times — the rule
 * `useRepresentatives` and `useCompassData` already follow.
 *
 * 🔴 COMMUNITIES ARE NOT IN THE `slices` RECORD, and must not be put there.
 * `useAllSlices` returns `Partial<Record<SliceType, SliceInfo>>` — keyed by slice
 * TYPE — so two communities would collapse into one slot and the second would
 * vanish with no error. That is why this is an array.
 *
 * Two queries rather than a join: `communities` is gated by
 * `communities_select_member` (the member's own slice_members rows) and
 * `community_moderators` by `community_moderators_select_own`. Each returns only
 * what this viewer may see, so `isModerator` is computed from rows the database
 * already decided they could have, not from a flag the client chose to trust.
 */
async function fetchCommunities(userId: string): Promise<CommunityInfo[]> {
  try {
    const { data: rows, error } = await supabase
      .schema('civic_spaces')
      .from('communities')
      .select('id, slice_id, slug, name, tagline, icon_url')
      .order('name')

    if (error) throw error

    const { data: modRows, error: modError } = await supabase
      .schema('civic_spaces')
      .from('community_moderators')
      .select('community_id')
      .eq('user_id', userId)

    if (modError) throw modError

    const moderated = new Set((modRows ?? []).map((m) => m.community_id as string))

    return (rows ?? []).map((row) => ({
      id: row.id as string,
      sliceId: row.slice_id as string,
      slug: row.slug as string,
      name: row.name as string,
      tagline: (row.tagline as string | null) ?? null,
      iconUrl: (row.icon_url as string | null) ?? null,
      isModerator: moderated.has(row.id as string),
    }))
  } catch (err) {
    // Same boundary as useAllSlices: a reserved, never-real id gets fixtures. A
    // real Supabase user id cannot collide with it, so this is safe in production
    // and never overrides a real member's real data.
    if (isSyntheticUserId(userId)) return MOCK_COMMUNITIES
    throw err
  }
}

export function useCommunities(userId: string | null): UseCommunitiesResult {
  const { data, isLoading } = useQuery({
    queryKey: ['communities', userId],
    queryFn: () => fetchCommunities(userId!),
    enabled: !!userId,
  })

  return {
    communities: data ?? [],
    isLoading,
  }
}
