import { useInfiniteQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { isSyntheticUserId, MOCK_ROSTER } from '../lib/devMockData'
import type { RosterMember } from '../types/database'

/** One page. Deliberately past a round number in the fixtures, see devMockData. */
export const PAGE_LIMIT = 50

interface RosterPage {
  rows: RosterMember[]
  /**
   * 🔴 COMMUNITY-WIDE, from the server. The client used to derive this by
   * filtering the LOADED, SEARCH-FILTERED rows, so typing a name into the roster
   * box made a three-moderator community report one and disable "Step down"
   * with a sentence that was untrue. §8.6's rule -- derive from what the query
   * read, never from what survived a filter -- applies to a count as much as to
   * a page.
   */
  moderatorCount: number
  /**
   * 🔴 WHAT THE PAGED QUERY READ, not what survived anything. This is the only
   * honest input to "is there another page" — see check:write-access 85, where
   * paging on a filtered length stopped the member directory at the first
   * suspended member in user_id order and hid everyone after them.
   */
  fetched: number
}

/**
 * A community's roster, paged and searchable.
 *
 * 🔴 AN ATTRIBUTION READ, NOT A DISCOVERY READ (design §8.8). A moderator must
 * see every member in order to remove one, suspended members included — so this
 * must NOT go through `discoverable_members` and must NOT filter on
 * `is_suspended`. The invite search beside it is the opposite and stays on that
 * RPC (C3). `check:write-access` 107 asserts the SQL half of this; the client
 * cannot apply such a filter anyway, because `is_suspended` is refused to
 * `authenticated` and selecting or filtering on it is a 42501 for the whole
 * request (C4).
 */
export function useCommunityRoster(
  communityId: string | null,
  options: { search?: string; userId?: string | null } = {},
) {
  const search = (options.search ?? '').trim()

  return useInfiniteQuery<RosterPage, Error>({
    queryKey: ['community-roster', communityId, search],
    enabled: !!communityId,
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) =>
      lastPage.fetched < PAGE_LIMIT ? undefined : allPages.length * PAGE_LIMIT,
    queryFn: async ({ pageParam }) => {
      if (!import.meta.env.VITE_SUPABASE_URL && isSyntheticUserId(options.userId ?? null)) {
        // 🔴 The fixture branch honours `search` and `pageParam`. Plan 1 left an
        // equivalent branch ignoring its search term, which made the "no match"
        // state unreachable on a fresh clone — a state nobody could look at.
        const all = MOCK_ROSTER.filter(
          (m) => !search || m.displayName.toLowerCase().includes(search.toLowerCase()),
        )
        const offset = pageParam as number
        const rows = all.slice(offset, offset + PAGE_LIMIT)
        return {
          rows,
          fetched: rows.length,
          moderatorCount: MOCK_ROSTER.filter((m) => m.isModerator).length,
        }
      }

      const { data, error } = await supabase
        .schema('civic_spaces')
        .rpc('community_roster', {
          p_community_id: communityId,
          p_search: search || null,
          p_limit: PAGE_LIMIT,
          p_offset: pageParam as number,
        })

      if (error) throw error

      const raw = (data ?? []) as Record<string, unknown>[]
      return {
        rows: raw.map((r) => ({
          userId: r.user_id as string,
          displayName: r.display_name as string,
          avatarUrl: (r.avatar_url as string | null) ?? null,
          tier: (r.tier as string | null) ?? null,
          joinedAt: r.joined_at as string,
          isModerator: Boolean(r.is_moderator),
          canInvite: Boolean(r.can_invite),
        })),
        // Every row carries the same `fetched`; an empty page means zero read.
        fetched: Number(raw[0]?.fetched ?? raw.length),
        moderatorCount: Number(raw[0]?.moderator_count ?? 0),
      }
    },
  })
}
