import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { isSyntheticUserId } from '../lib/devMockData'

export interface ProfileCommunity {
  communityId: string
  name: string
  slug: string
}

/**
 * Which communities a profile may show — Phase 20-02, plan 3 §8.8.
 *
 * 🔴 THE DECISION IS ENTIRELY THE SERVER'S. `profile_communities` applies all
 * three terms — the community's `allow_member_display`, the member's own row,
 * and whether this viewer satisfies its scope — and returns only what this
 * viewer may have. There is nothing for this hook to filter, and filtering here
 * would mean the rows had already arrived.
 *
 * ⛔ IT MUST NOT READ `community_member_display` DIRECTLY. That table's own
 * policy returns the CALLER's rows, which is the wrong question entirely:
 * "which communities has this OTHER person chosen to show me". check:write-access
 * 122 fails on a direct read.
 *
 * ⚠ AND DO NOT "FIX" `useProfileSlices`. It reads another member's
 * `slice_members` and gets zero rows, which is what keeps membership off
 * profiles today — the phase design names that as the trap. This DEFINER is the
 * display path; a relaxed policy never is.
 */
export function useProfileCommunities(profileUserId: string | null, viewerId: string | null) {
  return useQuery<ProfileCommunity[], Error>({
    queryKey: ['profile-communities', profileUserId],
    enabled: !!profileUserId,
    queryFn: async () => {
      // 🔑 The fresh-clone answer is NONE, which is the honest default: the
      //    fixture member has turned nothing on, and a fixture that showed a
      //    community here would make the off state unreachable to look at.
      if (!import.meta.env.VITE_SUPABASE_URL && isSyntheticUserId(viewerId)) return []

      const { data, error } = await supabase
        .schema('civic_spaces')
        .rpc('profile_communities', { p_user_id: profileUserId })
      if (error) throw error
      return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
        communityId: r.community_id as string,
        name: r.name as string,
        slug: r.slug as string,
      }))
    },
  })
}
