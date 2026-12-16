import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import type { ConnectedProfile } from '../types/database'

export function useProfile(userId: string | null) {
  const query = useQuery({
    queryKey: ['profile', userId],
    queryFn: async () => {
      // 🔴 Two reads, on purpose. Since ev-accounts CA_0750 (audit D4-06) a signed-in
      // member may read five columns of connected_profiles — user_id, display_name,
      // avatar_url, tier, created_at — for ANY member, and is refused account_standing,
      // is_suspended, updated_at and ui_theme for every row, their own included. A
      // column grant cannot say "only your own row". So the viewer's own standing comes
      // from my_profile_standing() (CA_0749), which reads the caller's row by the JWT
      // and takes no id argument. Never add a standing column back to the select
      // below: after CA_0750 the whole request fails with 42501 and writeGate loses
      // its third input.
      const [row, standing] = await Promise.all([
        supabase
          .schema('civic_spaces')
          // 🔴 PUBLIC READER: see below. 18-02 asserts that anon cannot read
          // connected_profiles AT ALL, so any of these that ran for a reader with no
          // account would 403 and break its panel. The DEFAULT is "does not run" — if
          // one of them turns out to need public data that is a new RPC and a new
          // decision, never a new grant.
          // DOES NOT RUN. enabled: !!userId — this is the VIEWER's own profile, and a
          // public reader has no id to look up.
          .from('connected_profiles')
          .select('user_id, display_name, avatar_url, tier')
          .eq('user_id', userId!)
          .single(),
        // DOES NOT RUN for a public reader either: same `enabled`, and anon holds no
        // EXECUTE on it.
        supabase.schema('civic_spaces').rpc('my_profile_standing').maybeSingle(),
      ])

      if (row.error) throw row.error
      if (standing.error) throw standing.error
      const s = standing.data as Pick<ConnectedProfile, 'account_standing' | 'is_suspended'> | null
      return {
        ...row.data,
        // No standing row means no profile row, and the read above has already thrown
        // for that. These defaults are never reached in practice; they read as
        // "not suspended", the same direction `is_suspended === true` already fails in.
        account_standing: s?.account_standing ?? 'active',
        is_suspended: s?.is_suspended ?? false,
      } as ConnectedProfile
    },
    enabled: !!userId,
    staleTime: 5 * 60 * 1000,
  })

  return {
    profile: query.data ?? null,
    isLoading: query.isLoading,
  }
}
