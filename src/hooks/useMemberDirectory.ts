import { useInfiniteQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import type { ConnectedProfile } from '../types/database'

export interface MemberProfile {
  user_id: string
  display_name: string
  avatar_url: string | null
  tier: ConnectedProfile['tier']
}

const PAGE_LIMIT = 50

/**
 * One page: the members to show, and how many slice_members rows step 1 actually read.
 *
 * 🔴 `fetched` is not `members.length` and that is the entire point. Step 2 drops rows
 * (a suspended member, an author with no profile row), so a full page of 50 memberships
 * can return 49 people — and `getNextPageParam`'s "a short page is the last page" rule
 * would then stop the list dead, hiding everyone after the first suspended member in
 * `user_id` order. Paginate on what the PAGED query read, never on what survived a
 * filter applied after it.
 */
interface DirectoryPage {
  members: MemberProfile[]
  fetched: number
}

export function useMemberDirectory(sliceId: string | null) {
  return useInfiniteQuery<
    DirectoryPage,
    Error,
    { pages: DirectoryPage[] },
    string[],
    number
  >({
    queryKey: ['member-directory', sliceId ?? ''],
    queryFn: async ({ pageParam }) => {
      if (!sliceId) return { members: [], fetched: 0 }

      // Step 1: Fetch user_ids for this slice, with pagination
      const { data: memberRows, error: memberError } = await supabase
        .schema('civic_spaces')
        .from('slice_members')
        .select('user_id')
        .eq('slice_id', sliceId)
        .order('user_id', { ascending: true })
        .range(pageParam, pageParam + PAGE_LIMIT - 1)

      if (memberError) throw memberError
      if (!memberRows || memberRows.length === 0) return { members: [], fetched: 0 }

      const userIds = memberRows.map((r) => r.user_id)

      // Step 2: Fetch profiles for those IDs
      const { data: profiles, error: profilesError } = await supabase
        .schema('civic_spaces')
        // 🔴 PUBLIC READER: see below. 18-02 asserts that anon cannot read
        // connected_profiles AT ALL, so any of these that ran for a reader with no
        // account would 403 and break its panel. The DEFAULT is "does not run" — if
        // one of them turns out to need public data that is a new RPC and a new
        // decision, never a new grant.
        // DOES NOT RUN. AppShell gates the whole panel on isAuthenticated AND on the
        // member's own slices. It reads slice_members — who lives where — which D-34
        // withholds from readers with no account outright, counts included. anon holds
        // no EXECUTE on discoverable_members either.
        //
        // 🔴 discoverable_members (ev-accounts CA_0749) applies the suspension filter on
        // the SERVER, ordered by display_name, at most 50 rows (= PAGE_LIMIT, so a page
        // of ids is never cut short). It moved there from a client-side
        // `.not('is_suspended', …)` because since CA_0750 (audit D4-06) a signed-in
        // member may not read another member's is_suspended at all — and Postgres
        // needs read permission on a column to FILTER on it, not only to return it.
        // Everything below about WHERE the filter belongs still holds; only the place
        // it runs changed.
        .rpc('discoverable_members', { p_user_ids: userIds, p_limit: PAGE_LIMIT })
        // 🔴 DISCOVERY SURFACE, so a suspended member is hidden here. Suspension stops a
        // member writing; until 2026-12-14 it did not take them off the add-a-friend list,
        // so the people who reported someone could still find and add them (accounts note
        // 13 §2). This is one of exactly TWO places the filter belongs — here and
        // useMemberSearch. It must NOT be pushed down into a view or an RLS policy, and it
        // must NOT be copied to useFeed / useBoostedFeed: those join this table for
        // ATTRIBUTION, and hiding the row there takes a suspended member's name off their
        // own past posts, which stay in the feed because suspension is not deletion. An
        // unattributed post in public is a worse artefact than the one we are fixing.
        //
        // `IS NOT TRUE`, not `= false`, matching every public RPC (20261030000100). The
        // column is GENERATED from account_standing so it is never NULL on a row that
        // exists; the form is the one that fails OPEN if that ever stops being true.
        // Hiding on a false positive is the direction that cannot happen: ev-accounts
        // reply 12 §1 measured that connect.account_standing is written BEFORE our mirror,
        // in a try/catch that never rethrows, so `true` implies genuinely suspended. The
        // residual false negatives leave a suspended member visible, which is exactly
        // today's behaviour — strictly an improvement, and it can strand nobody.

      if (profilesError) throw profilesError

      return {
        members: ((profiles ?? []) as MemberProfile[]).map((p) => ({
          user_id: p.user_id,
          display_name: p.display_name,
          avatar_url: p.avatar_url,
          tier: p.tier,
        })),
        fetched: memberRows.length,
      }
    },
    getNextPageParam: (lastPage, allPages): number | undefined => {
      // `fetched`, never `members.length` — see DirectoryPage.
      if (lastPage.fetched < PAGE_LIMIT) return undefined
      return allPages.length * PAGE_LIMIT
    },
    initialPageParam: 0,
    enabled: !!sliceId,
    staleTime: 2 * 60 * 1000,
  })
}
