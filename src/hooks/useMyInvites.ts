import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import type { PendingInvite } from '../types/database'
import { isSyntheticUserId, MOCK_PENDING_INVITES } from '../lib/devMockData'
import { noteWriteError } from '../lib/writeRefusal'

/**
 * The invitations addressed to this member, and the two ways to answer one.
 *
 * 🔴 THIS GOES THROUGH A DEFINER AND IT HAS TO. The person reading an invitation
 * is NOT YET A MEMBER, and all three policies that reach a community key on
 * membership — `communities_select_member`, `community_moderators_select_own`
 * and `slice_members_select_own`. So an invitee can read nothing about the
 * community from any table: not its name, not its tagline, not who moderates it.
 * `my_community_invites` is the only path to the card's contents.
 *
 * 🔴 IT IS NOT A `connected_profiles` READER, so it is deliberately absent from
 * `check:write-access` 82's enumeration. The moderator NAMES on the card are
 * resolved server-side inside the DEFINER; the client never touches that table
 * here. Adding this file to 82's ROLE map would make the guard fail as
 * "classified but not found" — the classification is for files the enumeration
 * can see.
 */
export function useMyInvites(userId: string | null) {
  const { data, isLoading } = useQuery<PendingInvite[], Error>({
    queryKey: ['my-invites', userId],
    enabled: !!userId,
    staleTime: 60 * 1000,
    queryFn: async () => {
      // Fresh clone: no Supabase, so the fixtures answer. Three of them, at one,
      // two and three moderators, so every byline form is visible without a
      // database — the plural case is live in production today.
      if (!import.meta.env.VITE_SUPABASE_URL && isSyntheticUserId(userId)) {
        return MOCK_PENDING_INVITES
      }

      const { data: rows, error } = await supabase
        .schema('civic_spaces')
        .rpc('my_community_invites')

      if (error) throw error

      return ((rows ?? []) as Record<string, unknown>[]).map((r) => ({
        inviteId: r.invite_id as string,
        communityId: r.community_id as string,
        communityName: r.community_name as string,
        communityTagline: (r.community_tagline as string | null) ?? null,
        moderatorNames: (r.moderator_names as string[] | null) ?? [],
        inviterName: r.inviter_name as string,
        createdAt: r.created_at as string,
      }))
    },
  })

  return { invites: data ?? [], isLoading }
}

/**
 * Accept or decline. Both are DEFINERs whose transition is a single UPDATE with
 * `status = 'pending'` in its own WHERE clause, so answering twice — or racing
 * yourself across two tabs — refuses rather than joining twice.
 *
 * `noteWriteError` beside each throw: the standing rule for any new write path.
 * A hook that skips it is a surface that goes on offering a control the database
 * can only refuse.
 */
export function useInviteActions() {
  const queryClient = useQueryClient()

  const settle = () => {
    // Accepting changes which communities exist for this member, so the shell's
    // own list has to be refetched, not just this page's.
    void queryClient.invalidateQueries({ queryKey: ['my-invites'] })
    void queryClient.invalidateQueries({ queryKey: ['communities'] })
    void queryClient.invalidateQueries({ queryKey: ['notifications'] })
  }

  const accept = useMutation({
    mutationFn: async (inviteId: string) => {
      const { error } = await supabase
        .schema('civic_spaces')
        .rpc('accept_community_invite', { p_invite_id: inviteId })
      if (error) {
        noteWriteError(error)
        throw error
      }
    },
    onSuccess: settle,
  })

  const decline = useMutation({
    mutationFn: async (inviteId: string) => {
      const { error } = await supabase
        .schema('civic_spaces')
        .rpc('decline_community_invite', { p_invite_id: inviteId })
      if (error) {
        noteWriteError(error)
        throw error
      }
    },
    onSuccess: settle,
  })

  return { accept, decline }
}
