import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useDebounced } from './useDebounced'
import type { MemberProfile } from './useMemberDirectory'

/**
 * The shortest term worth asking the database about. Exported because the panel
 * decides when to SHOW search mode and this decides when to RUN a search, and
 * the two reading different numbers is a panel stuck on a spinner.
 */
export const MIN_SEARCH_LENGTH = 2

/** Long enough that a typist is not generating a request per keystroke. */
const DEBOUNCE_MS = 250

export function useMemberSearch(
  term: string,
  crossSlice: boolean,
  sliceId: string | null,
) {
  const typed = term.trim()
  const settled = useDebounced(typed, DEBOUNCE_MS)
  const enabled = settled.length >= MIN_SEARCH_LENGTH

  const result = useQuery<MemberProfile[], Error>({
    queryKey: ['member-search', settled, crossSlice, sliceId ?? ''],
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
          // DOES NOT RUN. Same panel, same gate as useMemberDirectory; anon holds no
          // EXECUTE on discoverable_members.
          // 🔴 DISCOVERY, so suspended members are hidden — by the function, on the
          // server, because the client may no longer read is_suspended (ev-accounts
          // CA_0750). See useMemberDirectory for why this belongs here and NOT on the
          // feed's author join. The name fragment is matched literally (% and _ too).
          .rpc('discoverable_members', { p_term: settled, p_limit: 50 })

        if (error) throw error
        return ((data ?? []) as MemberProfile[]).map((p) => ({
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
          // 🔴 Both branches go through discoverable_members, or the gap survives in
          // whichever one was missed — the cross-slice arm and the one-slice arm are the
          // same question asked twice.
          .rpc('discoverable_members', { p_term: settled, p_user_ids: memberIds, p_limit: 50 })

        if (error) throw error
        return ((data ?? []) as MemberProfile[]).map((p) => ({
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

  // 🔴 `settledTerm` is the string these rows ARE FOR, and a caller that renders
  // them without it renders the previous search. `isLoading` is not enough on
  // its own: for DEBOUNCE_MS after a keystroke the query key has not changed, so
  // React Query is idle and still holding the PREVIOUS term's members — the same
  // trap usePlaceSearch documents, where it opened the wrong city. Compare this
  // against the live input before treating a list as an answer to what is on
  // screen now.
  return { ...result, settledTerm: settled }
}
