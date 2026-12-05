import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { supabase } from '../lib/supabase'
import type { BoostedPostWithAuthor } from '../types/database'
import type { BoostedFeedCursor } from '../lib/cursors'
import { isMockSliceId, getMockBoostedFeedPage } from '../lib/devMockData'
import { DELETED_MEMBER_NAME } from '../lib/deletedMember'

const PAGE_SIZE = 20

async function fetchBoostedFeedPage(
  sliceId: string,
  cursor?: BoostedFeedCursor,
): Promise<BoostedPostWithAuthor[]> {
  // Mock slices (local dev without a real login) never exist in Supabase —
  // serve local fixture posts instead of hitting the RPC.
  if (isMockSliceId(sliceId)) {
    return cursor ? [] : getMockBoostedFeedPage(sliceId)
  }

  // Call the RPC — returns posts with boosted_at synthetic sort key
  const { data: posts, error } = await supabase.schema('civic_spaces').rpc('get_boosted_feed_filtered', {
    p_slice_id: sliceId,
    p_limit: PAGE_SIZE,
    p_cursor_at: cursor?.boosted_at ?? null,
    p_cursor_id: cursor?.id ?? null,
  })
  if (error) throw error
  if (!posts || posts.length === 0) return []

  // Batch fetch profiles for all unique authors
  const userIds = [...new Set(posts.map((p: any) => p.author_id as string))]
  const { data: profiles } = await supabase
    .schema('civic_spaces')
    // 🔴 PUBLIC READER: see below. 18-02 asserts that anon cannot read
    // connected_profiles AT ALL, so any of these that ran for a reader with no
    // account would 403 and break its panel. The DEFAULT is "does not run" — if
    // one of them turns out to need public data that is a new RPC and a new
    // decision, never a new grant.
    // REPLACED BY AN RPC IN THIS PHASE. SliceFeedPanel passes null here for a
    // public place, so this query does not run; usePublicFeed answers instead.
    .from('connected_profiles')
    .select('user_id, display_name, avatar_url, tier')
    .in('user_id', userIds)

  const profileMap = new Map(
    (profiles ?? []).map((p: any) => [p.user_id, p]),
  )

  return posts.map((p: any) => ({
    ...p,
    user_id: p.author_id,
    title: p.title ?? null,
    edit_history: p.edit_history ?? [],
    author: profileMap.get(p.author_id) ?? {
      display_name: DELETED_MEMBER_NAME,
      avatar_url: null,
      tier: 'connected',
    },
  })) as BoostedPostWithAuthor[]
}

export function useBoostedFeed(sliceId: string | null) {
  const queryClient = useQueryClient()

  // Realtime invalidation — invalidate on any post change in this slice
  useEffect(() => {
    // Fixture slices have no rows to watch, and their join fails the slice_id filter check.
    if (!sliceId || isMockSliceId(sliceId)) return
    const channel = supabase
      .channel(`boosted-feed-${sliceId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'civic_spaces',
          table: 'posts',
          filter: `slice_id=eq.${sliceId}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ['boosted-feed', sliceId] })
        },
      )
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [sliceId, queryClient])

  return useInfiniteQuery<
    BoostedPostWithAuthor[],
    Error,
    { pages: BoostedPostWithAuthor[][] },
    string[],
    BoostedFeedCursor | undefined
  >({
    queryKey: ['boosted-feed', sliceId ?? ''],
    queryFn: ({ pageParam }) =>
      fetchBoostedFeedPage(sliceId!, pageParam),
    initialPageParam: undefined,
    getNextPageParam: (lastPage): BoostedFeedCursor | undefined => {
      if (lastPage.length < PAGE_SIZE) return undefined
      const last = lastPage[lastPage.length - 1]
      if (!last) return undefined
      // CRITICAL: cursor must use boosted_at (synthetic sort key), not created_at
      return { boosted_at: last.boosted_at, id: last.id }
    },
    enabled: !!sliceId,
  })
}
