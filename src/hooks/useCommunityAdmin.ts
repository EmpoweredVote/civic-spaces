import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { isSyntheticUserId, MOCK_SENT_INVITES } from '../lib/devMockData'
import type { SentInvite } from '../types/database'

const INVITE_PAGE_LIMIT = 50

/**
 * The invites this community has sent.
 *
 * 🔴 THIS NEEDS A DEFINER AND THE PLAN DID NOT HAVE ONE. The only policy on
 * `community_invites` is `invitee_id = current_user_id()`, so a moderator cannot
 * read the invites they SENT — found in the pre-flight scan, where this hook had
 * no producer anywhere. `community_invite_list` was added to the lifecycle
 * migration for it.
 */
export function useCommunityInvites(communityId: string | null, userId: string | null) {
  return useInfiniteQuery<{ rows: SentInvite[]; fetched: number }, Error>({
    queryKey: ['community-invites', communityId],
    enabled: !!communityId,
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) =>
      lastPage.fetched < INVITE_PAGE_LIMIT ? undefined : allPages.length * INVITE_PAGE_LIMIT,
    queryFn: async ({ pageParam }) => {
      if (!import.meta.env.VITE_SUPABASE_URL && isSyntheticUserId(userId)) {
        return { rows: MOCK_SENT_INVITES, fetched: MOCK_SENT_INVITES.length }
      }

      const { data, error } = await supabase
        .schema('civic_spaces')
        .rpc('community_invite_list', {
          p_community_id: communityId,
          p_limit: INVITE_PAGE_LIMIT,
          p_offset: pageParam as number,
        })

      if (error) throw error

      const raw = (data ?? []) as Record<string, unknown>[]
      return {
        rows: raw.map((r) => ({
          inviteId: r.invite_id as string,
          inviteeName: r.invitee_name as string,
          inviterName: r.inviter_name as string,
          status: r.status as SentInvite['status'],
          createdAt: r.created_at as string,
          respondedAt: (r.responded_at as string | null) ?? null,
        })),
        fetched: Number(raw[0]?.fetched ?? raw.length),
      }
    },
  })
}

/**
 * Every write a community moderator makes.
 *
 * 🔴 EVERY ONE OF THESE IS RE-AUTHORISED INSIDE ITS OWN DEFINER, under
 * `civic_spaces.current_user_id()`. Hiding a button is courtesy; the function is
 * the authorisation. Measured 2026-12-29: a community moderator calling any of
 * these against another community is refused `forbidden`, with a control proving
 * the actor held no platform-moderator row.
 *
 * ⚠ These do NOT call `noteWriteError`. That latch exists for a `42501` from RLS
 * refusing a write the UI offered — it closes the composer page-wide. These are
 * DEFINER calls that raise a named `forbidden` instead, and latching the whole
 * page shut because a moderator clicked Remove on the one member they may not
 * remove would be a far worse answer than the toast each caller shows.
 */
export function useCommunityAdmin(communityId: string | null) {
  const queryClient = useQueryClient()

  const settle = () => {
    void queryClient.invalidateQueries({ queryKey: ['community-roster', communityId] })
    void queryClient.invalidateQueries({ queryKey: ['community-invites', communityId] })
    void queryClient.invalidateQueries({ queryKey: ['communities'] })
  }

  // 🔴 SIX EXPLICIT useMutation CALLS, not a loop or a helper that wraps one.
  // A hook called from inside another function happens to work while that
  // function is invoked unconditionally in a fixed order, and breaks silently
  // the first time someone makes one of them conditional. Written out, the rule
  // is enforced by the shape.
  const invite = useMutation<void, Error, { p_community_id: string; p_invitee_id: string }>({
    mutationFn: (p) => rpc('invite_to_community', p),
    onSuccess: settle,
  })
  const revoke = useMutation<void, Error, { p_invite_id: string }>({
    mutationFn: (p) => rpc('revoke_community_invite', p),
    onSuccess: settle,
  })
  const leave = useMutation<void, Error, { p_community_id: string }>({
    mutationFn: (p) => rpc('leave_community', p),
    onSuccess: settle,
  })
  const appoint = useMutation<void, Error, { p_community_id: string; p_user_id: string }>({
    mutationFn: (p) => rpc('appoint_community_moderator', p),
    onSuccess: settle,
  })
  const removeModerator = useMutation<void, Error, { p_community_id: string; p_user_id: string }>({
    mutationFn: (p) => rpc('remove_community_moderator', p),
    onSuccess: settle,
  })
  const setCanInvite = useMutation<
    void,
    Error,
    { p_community_id: string; p_user_id: string; p_can_invite: boolean }
  >({
    mutationFn: (p) => rpc('set_moderator_can_invite', p),
    onSuccess: settle,
  })

  return { invite, revoke, leave, appoint, removeModerator, setCanInvite }
}

async function rpc(fn: string, params: Record<string, unknown>): Promise<void> {
  const { error } = await supabase.schema('civic_spaces').rpc(fn, params)
  if (error) throw error
}
