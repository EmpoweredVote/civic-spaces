import { useInfiniteQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { isSyntheticUserId, MOCK_HISTORY } from '../lib/devMockData'
import type { HistoryEntry } from '../types/database'

/** One page of the trail. */
export const HISTORY_PAGE_LIMIT = 50

interface HistoryPage {
  rows: HistoryEntry[]
  /**
   * 🔴 WHAT THE PAGED QUERY READ, BEFORE THE COLLAPSE — not what came back.
   * `community_history` collapses an administrator's reads to one row per day,
   * so a page of 50 rows can render as 12. Paging on the rendered count is
   * `check:write-access` 85 with a collapse instead of a filter: "a short page is
   * the last page" would stop the trail at the first busy day and hide every
   * removal older than it.
   */
  fetched: number
  /** From the server, under the caller's own authority. Never a client guess. */
  viewerIsModerator: boolean
}

/**
 * A community's action trail, paged.
 *
 * 🔴 ONE HOOK FOR BOTH SURFACES. §8.1: the History group inside Manage and the
 * member-facing governance panel are THE SAME SURFACE — "the moderator's view
 * adds the controls, not the facts." The difference between the two renderings
 * comes from the server's answer to who is asking, never from a prop.
 */
export function useCommunityHistory(communityId: string | null, userId: string | null) {
  return useInfiniteQuery<HistoryPage, Error>({
    queryKey: ['community-history', communityId],
    enabled: !!communityId,
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) =>
      lastPage.fetched < HISTORY_PAGE_LIMIT ? undefined : allPages.length * HISTORY_PAGE_LIMIT,
    queryFn: async ({ pageParam }) => {
      if (!import.meta.env.VITE_SUPABASE_URL && isSyntheticUserId(userId)) {
        const offset = pageParam as number
        const rows = MOCK_HISTORY.slice(offset, offset + HISTORY_PAGE_LIMIT)
        return { rows, fetched: rows.length, viewerIsModerator: true }
      }

      const { data, error } = await supabase
        .schema('civic_spaces')
        .rpc('community_history', {
          p_community_id: communityId,
          p_limit: HISTORY_PAGE_LIMIT,
          p_offset: pageParam as number,
        })

      if (error) throw error

      const raw = (data ?? []) as Record<string, unknown>[]
      return {
        rows: raw.map((r) => ({
          entryId: r.entry_id as string,
          action: r.action as string,
          actorName: (r.actor_name as string | null) ?? null,
          reversedActorName: (r.reversed_actor_name as string | null) ?? null,
          targetType: (r.target_type as string | null) ?? null,
          subjectName: (r.subject_name as string | null) ?? null,
          reasonLabel: (r.reason_label as string | null) ?? null,
          reasonNote: (r.reason_note as string | null) ?? null,
          createdAt: r.created_at as string,
          viewerIsModerator: Boolean(r.viewer_is_moderator),
        })),
        // Every row carries the same `fetched`; an empty page means zero read.
        fetched: Number(raw[0]?.fetched ?? raw.length),
        viewerIsModerator: Boolean(raw[0]?.viewer_is_moderator),
      }
    },
  })
}
