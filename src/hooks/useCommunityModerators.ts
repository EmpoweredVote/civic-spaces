import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { isSyntheticUserId } from '../lib/devMockData'

/**
 * The moderator names for a community, for any member of it.
 *
 * 🔴 NOT THE ROSTER. `community_roster` honours `roster_visibility`, whose
 * default is `anonymous`, and `community_moderators_select_own` returns only the
 * caller's own row — so without this a member who accepted an invitation could
 * no longer see who moderates the space, though the invitation card told them
 * before they joined. It discloses strictly less than that card already does to
 * a non-member: names only.
 */
export function useCommunityModerators(communityId: string | null, userId: string | null) {
  const { data } = useQuery<string[], Error>({
    queryKey: ['community-moderators', communityId],
    enabled: !!communityId,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      if (!import.meta.env.VITE_SUPABASE_URL && isSyntheticUserId(userId)) {
        return ['Ada Fairweather 1', 'Grace Okonkwo 2']
      }
      const { data: names, error } = await supabase
        .schema('civic_spaces')
        .rpc('community_moderator_names', { p_community_id: communityId })
      if (error) throw error
      return (names ?? []) as string[]
    },
  })

  return { moderatorNames: data ?? [] }
}
