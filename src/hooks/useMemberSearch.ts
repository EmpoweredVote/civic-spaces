import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import type { MemberProfile } from './useMemberDirectory'

export function useMemberSearch(
  term: string,
  crossSlice: boolean,
  sliceId: string | null,
) {
  const enabled = term.length >= 2

  return useQuery<MemberProfile[], Error>({
    queryKey: ['member-search', term, crossSlice, sliceId ?? ''],
    queryFn: async () => {
      if (crossSlice || !sliceId) {
        // Search all connected profiles
        const { data, error } = await supabase
          .schema('civic_spaces')
          // 🔴 PUBLIC READER: see below. 18-02 asserts that anon cannot read
          // connected_profiles AT ALL, so any of these that ran for a reader with no
          // account would 403 and break its panel. The DEFAULT is "does not run" — if
          // one of them turns out to need public data that is a new RPC and a new
          // decision, never a new grant.
          // DOES NOT RUN. Same panel, same gate as useMemberDirectory.
          .from('connected_profiles')
          .select('user_id, display_name, avatar_url, tier')
          .ilike('display_name', `%${term}%`)
          // 🔴 DISCOVERY, so suspended members are hidden. See useMemberDirectory for why
          // this is `IS NOT TRUE` and why it belongs here and NOT on the feed's author join.
          .not('is_suspended', 'is', true)
          .limit(50)

        if (error) throw error
        return (data ?? []).map((p) => ({
          user_id: p.user_id,
          display_name: p.display_name,
          avatar_url: p.avatar_url,
          tier: p.tier,
        }))
      } else {
        // Two-query: get slice member IDs, then filter by name
        const { data: memberRows, error: memberError } = await supabase
          .schema('civic_spaces')
          .from('slice_members')
          .select('user_id')
          .eq('slice_id', sliceId)

        if (memberError) throw memberError
        if (!memberRows || memberRows.length === 0) return []

        const memberIds = memberRows.map((r) => r.user_id)

        const { data, error } = await supabase
          .schema('civic_spaces')
          // DOES NOT RUN. Same panel, same gate as useMemberDirectory.
          .from('connected_profiles')
          .select('user_id, display_name, avatar_url, tier')
          .ilike('display_name', `%${term}%`)
          .in('user_id', memberIds)
          // 🔴 Both branches, or the gap survives in whichever one was missed — the
          // cross-slice arm and the one-slice arm are the same question asked twice.
          .not('is_suspended', 'is', true)
          .limit(50)

        if (error) throw error
        return (data ?? []).map((p) => ({
          user_id: p.user_id,
          display_name: p.display_name,
          avatar_url: p.avatar_url,
          tier: p.tier,
        }))
      }
    },
    enabled,
    staleTime: 30 * 1000, // 30 seconds
  })
}
