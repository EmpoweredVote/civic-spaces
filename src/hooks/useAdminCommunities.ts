import { useInfiniteQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { MOCK_ADMIN_COMMUNITIES } from '../lib/devMockData'

/**
 * Every community, paged and searchable, for the super-admin console.
 *
 * 🔴 THIS READS A DEFINER, NOT THE TABLE. `communities_select_member` scopes
 * `civic_spaces.communities` to the caller's own `slice_members` rows, and a
 * super-admin is not a member of most communities. The fix is NOT a super-admin
 * arm on that policy: that would put a new branch in the read path of every
 * community for every signed-in account, four weeks after `USING (true)` on
 * `slices` published a community's existence to anyone signed in. The blast
 * radius of the policy edit is the schema; the blast radius of this RPC is this
 * RPC.
 *
 * 🔴 PAGE ON `fetched`, NEVER ON `rows.length`. `fetched` is the count the paged
 * query READ, before anything else happened to the rows. This is the trap
 * `check:write-access` 85 exists for: useMemberDirectory pages on slice_members
 * and filters profiles afterwards, so "a short page is the last page" would stop
 * the list at the first filtered row and hide every row after it. 100 pins it
 * here, and 101 pins that 100 is reading this file and not an empty string.
 */

export interface AdminCommunityRow {
  id: string
  slug: string
  name: string
  tagline: string | null
  sliceId: string
  memberCount: number
  moderatorCount: number
  createdAt: string
}

export interface AdminCommunityPage {
  rows: AdminCommunityRow[]
  /** What the paged query READ. The only honest input to "is there another page". */
  fetched: number
}

export const PAGE_LIMIT = 50

export function useAdminCommunities({ search }: { search: string }) {
  return useInfiniteQuery({
    queryKey: ['admin-communities', search],
    initialPageParam: 0,
    queryFn: async ({ pageParam }): Promise<AdminCommunityPage> => {
      // A fresh clone has no Supabase; the console still has to render, and the
      // fixtures carry the zero-row and page-boundary cases the guards cannot.
      if (!import.meta.env.VITE_SUPABASE_URL) {
        const all = MOCK_ADMIN_COMMUNITIES
        const rows = all.slice(pageParam, pageParam + PAGE_LIMIT)
        return { rows, fetched: rows.length }
      }

      const { data, error } = await supabase
        .schema('civic_spaces')
        .rpc('admin_list_communities', {
          p_search: search.trim() === '' ? null : search.trim(),
          p_limit: PAGE_LIMIT,
          p_offset: pageParam,
        })

      if (error) throw error

      const raw = (data ?? []) as Array<Record<string, unknown>>
      return {
        rows: raw.map((row) => ({
          id: row.id as string,
          slug: row.slug as string,
          name: row.name as string,
          tagline: (row.tagline as string | null) ?? null,
          sliceId: row.slice_id as string,
          memberCount: Number(row.member_count ?? 0),
          moderatorCount: Number(row.moderator_count ?? 0),
          createdAt: row.created_at as string,
        })),
        // Every row carries the same `fetched`; an empty page reports zero, which
        // is the end of the list and not a missing field.
        fetched: Number(raw[0]?.fetched ?? raw.length),
      }
    },
    getNextPageParam: (lastPage, allPages) =>
      lastPage.fetched < PAGE_LIMIT ? undefined : allPages.length * PAGE_LIMIT,
  })
}
