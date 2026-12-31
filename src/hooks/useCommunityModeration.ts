import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'

/**
 * The two removals a community moderator can make — Phase 20-02, plan 3.
 *
 * 🔴 EVERY CALL IS RE-AUTHORISED INSIDE ITS OWN DEFINER, under
 * `civic_spaces.current_user_id()`: a moderator of THIS community, or a platform
 * moderator, and not suspended. Hiding a button is courtesy; the function is the
 * authorisation. Measured 2026-12-30 — a community moderator calling either
 * against another community is refused `forbidden`.
 *
 * 🔴 THE REASON IS REQUIRED BY THE DATABASE, not by this hook. `reasonKey` is an
 * FK into `moderation_reasons` and `action_log_removal_needs_a_reason` refuses a
 * removal without one. The picker is a courtesy to the moderator; a caller that
 * skipped it would be refused.
 *
 * ⚠ THESE DO NOT CALL `noteWriteError`. That latch exists for a `42501` from RLS
 * refusing a write the UI offered, and it closes the composer page-wide. These
 * are DEFINER calls that raise a named `forbidden` instead, and latching the
 * whole page shut because a moderator clicked Remove on the one member they may
 * not remove would be far worse than the toast each caller shows.
 * `useCommunityAdmin` records the same reasoning for the same reason.
 */
export function useCommunityModeration(communityId: string | null) {
  const queryClient = useQueryClient()

  const settle = () => {
    // 🔴 THE HISTORY FIRST. A removal that does not appear in the trail it was
    //    promised to appear in is the invitation card's promise broken on the
    //    first click a moderator makes.
    void queryClient.invalidateQueries({ queryKey: ['community-history', communityId] })
    void queryClient.invalidateQueries({ queryKey: ['community-roster', communityId] })
    void queryClient.invalidateQueries({ queryKey: ['boosted-feed'] })
    void queryClient.invalidateQueries({ queryKey: ['feed'] })
    void queryClient.invalidateQueries({ queryKey: ['communities'] })
  }

  const removePost = useMutation<
    void,
    Error,
    { p_post_id: string; p_reason_key: string; p_reason_note: string | null }
  >({
    mutationFn: (p) => rpc('community_remove_post', p),
    onSuccess: settle,
  })

  const removeMember = useMutation<
    void,
    Error,
    { p_community_id: string; p_user_id: string; p_reason_key: string; p_reason_note: string | null }
  >({
    mutationFn: (p) => rpc('remove_community_member', p),
    onSuccess: settle,
  })

  return { removePost, removeMember }
}

async function rpc(fn: string, params: Record<string, unknown>): Promise<void> {
  const { error } = await supabase.schema('civic_spaces').rpc(fn, params)
  if (error) throw error
}
