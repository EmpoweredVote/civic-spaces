import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { isSyntheticUserId, MOCK_ADMIN_TRAIL, MOCK_ROSTER, getMockFeedPage, MOCK_LIVE_COMMUNITY_SLICE_ID } from '../lib/devMockData'
import type { PostWithAuthor, RosterMember, AdminTrailEntry } from '../types/database'

export const ADMIN_PAGE_LIMIT = 50

/**
 * A super-admin reading inside a community — Phase 20-02, plan 3 task 7.
 *
 * 🔴 EVERY ONE OF THESE WRITES AN `action_log` ROW ON THE SERVER. §8.5: the log
 * is what makes the reach legitimate rather than merely available, and it
 * protects the admin as much as the member.
 *
 * 🔴 SO NOTHING HERE IS PREFETCHED, AND NOTHING IS `enabled` BY DEFAULT. A hook
 * that warms the cache on hover writes the trail on hover: the community's
 * History would then show an administrator "reading" a space nobody opened, and
 * every entry in it would be worth slightly less.
 */
export function useAdminCommunityFeed(communityId: string | null, userId: string | null) {
  return useInfiniteQuery<{ rows: PostWithAuthor[]; fetched: number }, Error>({
    queryKey: ['admin-community-feed', communityId],
    enabled: !!communityId,
    initialPageParam: null as { created_at: string; id: string } | null,
    getNextPageParam: (lastPage) =>
      lastPage.fetched < 20
        ? undefined
        : (() => {
            const last = lastPage.rows[lastPage.rows.length - 1]
            return last ? { created_at: last.created_at, id: last.id } : undefined
          })(),
    queryFn: async ({ pageParam }) => {
      if (!import.meta.env.VITE_SUPABASE_URL && isSyntheticUserId(userId)) {
        const rows = getMockFeedPage(MOCK_LIVE_COMMUNITY_SLICE_ID)
        return { rows, fetched: rows.length }
      }
      const cursor = pageParam as { created_at: string; id: string } | null
      const { data, error } = await supabase.schema('civic_spaces').rpc('admin_community_feed', {
        p_community_id: communityId,
        p_limit: 20,
        p_cursor_at: cursor?.created_at ?? null,
        p_cursor_id: cursor?.id ?? null,
      })
      if (error) throw error
      const raw = (data ?? []) as Record<string, unknown>[]
      return {
        rows: raw.map((r) => ({
          id: r.id as string,
          slice_id: r.slice_id as string,
          user_id: (r.author_user_id as string | null) ?? null,
          title: (r.title as string | null) ?? null,
          body: r.body as string,
          reply_count: Number(r.reply_count ?? 0),
          created_at: r.created_at as string,
          updated_at: r.updated_at as string,
          is_deleted: r.removed_by != null,
          removed_by: (r.removed_by as string | null) ?? null,
          reason_key: null,
          remover_name: (r.remover_name as string | null) ?? null,
          reason_label: (r.reason_label as string | null) ?? null,
          author: {
            display_name: r.author_display_name as string,
            avatar_url: (r.author_avatar_url as string | null) ?? null,
          },
        })),
        fetched: raw.length,
      }
    },
  })
}

/** 🔴 An ATTRIBUTION read, like `community_roster` — no suspension filter. */
export function useAdminCommunityRoster(communityId: string | null, userId: string | null) {
  return useInfiniteQuery<{ rows: RosterMember[]; fetched: number }, Error>({
    queryKey: ['admin-community-roster', communityId],
    enabled: !!communityId,
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) =>
      lastPage.fetched < ADMIN_PAGE_LIMIT ? undefined : allPages.length * ADMIN_PAGE_LIMIT,
    queryFn: async ({ pageParam }) => {
      if (!import.meta.env.VITE_SUPABASE_URL && isSyntheticUserId(userId)) {
        const offset = pageParam as number
        const rows = MOCK_ROSTER.slice(offset, offset + ADMIN_PAGE_LIMIT)
        return { rows, fetched: rows.length }
      }
      const { data, error } = await supabase.schema('civic_spaces').rpc('admin_community_roster', {
        p_community_id: communityId,
        p_search: null,
        p_limit: ADMIN_PAGE_LIMIT,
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
        fetched: Number(raw[0]?.fetched ?? raw.length),
      }
    },
  })
}

/**
 * The trail across every community, UNGROUPED.
 *
 * 🔑 It writes no trail row of its own: it returns no post body and no member's
 * words, only who did what, where and why. A log that logged its own reads would
 * grow without bound and bury what it was kept for.
 */
export function useAdminTrail(communityId: string | null, userId: string | null) {
  return useInfiniteQuery<{ rows: AdminTrailEntry[]; fetched: number }, Error>({
    queryKey: ['admin-trail', communityId],
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) =>
      lastPage.fetched < ADMIN_PAGE_LIMIT ? undefined : allPages.length * ADMIN_PAGE_LIMIT,
    queryFn: async ({ pageParam }) => {
      if (!import.meta.env.VITE_SUPABASE_URL && isSyntheticUserId(userId)) {
        const offset = pageParam as number
        const rows = MOCK_ADMIN_TRAIL.slice(offset, offset + ADMIN_PAGE_LIMIT)
        return { rows, fetched: rows.length }
      }
      const { data, error } = await supabase.schema('civic_spaces').rpc('admin_action_trail', {
        p_community_id: communityId,
        p_limit: ADMIN_PAGE_LIMIT,
        p_offset: pageParam as number,
      })
      if (error) throw error
      const raw = (data ?? []) as Record<string, unknown>[]
      return {
        rows: raw.map((r) => ({
          entryId: r.entry_id as string,
          action: r.action as string,
          actorName: (r.actor_name as string | null) ?? null,
          subjectName: (r.subject_name as string | null) ?? null,
          communityName: (r.community_name as string | null) ?? null,
          reasonLabel: (r.reason_label as string | null) ?? null,
          reasonNote: (r.reason_note as string | null) ?? null,
          createdAt: r.created_at as string,
        })),
        fetched: Number(raw[0]?.fetched ?? raw.length),
      }
    },
  })
}

/**
 * Appointing and removing platform moderators.
 *
 * ⚠ THIS GRANT CARRIES PLATFORM-WIDE SUSPEND through `mod_action`, not only
 * appeals (§12.1). The console says so where the click is.
 */
export interface PlatformModerator {
  userId: string
  displayName: string | null
  isSuperAdmin: boolean
}

export function usePlatformModerators() {
  const queryClient = useQueryClient()

  // \U0001f534 THE LIST IS WHAT MAKES APPOINT AND REMOVE SAFE TO OFFER. Without it the
  //    console showed a section headed "Platform moderators" that listed none,
  //    had no Remove, and so left remove_platform_moderator -- including its
  //    last-super-admin guard -- unreachable from the product. A bad appointment
  //    could then only be undone with direct SQL.
  const list = useQuery<PlatformModerator[], Error>({
    queryKey: ['platform-moderators'],
    queryFn: async () => {
      const { data, error } = await supabase.schema('civic_spaces').rpc('platform_moderators')
      if (error) throw error
      return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
        userId: r.user_id as string,
        displayName: (r.display_name as string | null) ?? null,
        isSuperAdmin: Boolean(r.is_super_admin),
      }))
    },
  })

  const settle = () => {
    void queryClient.invalidateQueries({ queryKey: ['platform-moderators'] })
    void queryClient.invalidateQueries({ queryKey: ['is-moderator'] })
    void queryClient.invalidateQueries({ queryKey: ['is-super-admin'] })
  }
  const appoint = useMutation<void, Error, { userId: string; superAdmin: boolean }>({
    mutationFn: async ({ userId, superAdmin }) => {
      const { error } = await supabase.schema('civic_spaces').rpc('appoint_platform_moderator', {
        p_user_id: userId,
        p_is_super_admin: superAdmin,
      })
      if (error) throw error
    },
    onSuccess: settle,
  })
  const remove = useMutation<void, Error, { userId: string }>({
    mutationFn: async ({ userId }) => {
      const { error } = await supabase.schema('civic_spaces').rpc('remove_platform_moderator', {
        p_user_id: userId,
      })
      if (error) throw error
    },
    onSuccess: settle,
  })
  return { moderators: list.data ?? [], isLoading: list.isLoading, appoint, remove }
}
