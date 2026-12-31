import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { isSyntheticUserId } from '../lib/devMockData'

/**
 * A community's two settings, and a member's own display switch.
 *
 * 🔑 `roster_visibility` (inward: who may enumerate the membership) and
 * `allow_member_display` (outward: may a member advertise this community at
 * all) are INDEPENDENT and are never collapsed into one control. The phase
 * design §7.5 says so, and they answer different questions to different people.
 */
export function useCommunitySettings(communityId: string | null) {
  const queryClient = useQueryClient()
  return useMutation<
    void,
    Error,
    { rosterVisibility: 'anonymous' | 'members'; allowMemberDisplay: boolean }
  >({
    mutationFn: async ({ rosterVisibility, allowMemberDisplay }) => {
      const { error } = await supabase.schema('civic_spaces').rpc('set_community_settings', {
        p_community_id: communityId,
        p_roster_visibility: rosterVisibility,
        p_allow_member_display: allowMemberDisplay,
      })
      if (error) throw error
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['communities'] })
      void queryClient.invalidateQueries({ queryKey: ['community-roster', communityId] })
      // 🔴 NOT the history: flipping roster_visibility must not change what any
      //    past entry says. subject_named was stored at removal time.
    },
  })
}

/**
 * The member's own switch for one community.
 *
 * 🔴 `null` IS OFF, AND OFF IS THE ABSENCE OF A ROW. There is no false to write:
 * the invitation card promises "your membership stays off your profile unless
 * you turn it on", and a database that has never heard of this table keeps that
 * promise.
 */
export function useMyCommunityDisplay(communityId: string | null, userId: string | null) {
  const queryClient = useQueryClient()

  const current = useQuery<'friends' | 'public' | null, Error>({
    queryKey: ['my-community-display', communityId],
    enabled: !!communityId && !!userId,
    queryFn: async () => {
      if (!import.meta.env.VITE_SUPABASE_URL && isSyntheticUserId(userId)) return null
      const { data, error } = await supabase
        .schema('civic_spaces')
        .from('community_member_display')
        .select('scope')
        .eq('community_id', communityId!)
        .maybeSingle()
      if (error) throw error
      return (data?.scope as 'friends' | 'public' | undefined) ?? null
    },
  })

  const set = useMutation<void, Error, { scope: 'friends' | 'public' | null }>({
    mutationFn: async ({ scope }) => {
      const { error } = await supabase.schema('civic_spaces').rpc('set_community_display', {
        p_community_id: communityId,
        p_scope: scope,
      })
      if (error) throw error
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['my-community-display', communityId] })
      void queryClient.invalidateQueries({ queryKey: ['profile-communities'] })
    },
  })

  return { scope: current.data ?? null, isLoading: current.isLoading, set }
}
