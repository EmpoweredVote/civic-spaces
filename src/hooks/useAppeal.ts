import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { isSyntheticUserId, MOCK_MODERATION_ACTION } from '../lib/devMockData'
import type { ModerationActionView } from '../types/database'

/**
 * What the subject of a removal may read about it, and how they appeal.
 *
 * 🔴 IT NEEDS ITS OWN RPC BECAUSE THE SUBJECT CANNOT READ `action_log`. That
 * table's only SELECT policy is `action_log_select_moderator`, so the person a
 * removal happened to has no way to see the reason they were given — which would
 * make goal 3 ("is told why and can appeal") unbuildable from the client.
 * `my_moderation_action` returns ONE row, only to that action's subject.
 */
export function useModerationAction(actionId: string | null, userId: string | null) {
  return useQuery<ModerationActionView | null, Error>({
    queryKey: ['moderation-action', actionId],
    enabled: !!actionId,
    queryFn: async () => {
      if (!import.meta.env.VITE_SUPABASE_URL && isSyntheticUserId(userId)) {
        return MOCK_MODERATION_ACTION
      }

      const { data, error } = await supabase
        .schema('civic_spaces')
        .rpc('my_moderation_action', { p_action_log_id: actionId })

      if (error) throw error

      const row = ((data ?? []) as Record<string, unknown>[])[0]
      // 🔑 NULL IS A REAL ANSWER, not an error: it means this action is not
      //    yours. The page says so without saying whose it is.
      if (!row) return null
      return {
        entryId: row.entry_id as string,
        action: row.action as ModerationActionView['action'],
        communityName: (row.community_name as string | null) ?? null,
        reasonLabel: (row.reason_label as string | null) ?? null,
        reasonNote: (row.reason_note as string | null) ?? null,
        createdAt: row.created_at as string,
        appealStatus: (row.appeal_status as ModerationActionView['appealStatus']) ?? null,
        decisionNote: (row.decision_note as string | null) ?? null,
        viewerIsSubject: Boolean(row.viewer_is_subject),
      }
    },
  })
}

/**
 * Decide one.
 *
 * 🔴 THE AUTHORISATION IS NOT HERE AND CANNOT BE. uphold_appeal is a PLATFORM
 * moderator writing into a community they do not moderate -- the one place this
 * design crosses community scope on purpose -- and its gate is a line inside the
 * function. Measured 2026-12-30: the community's OWN moderator is refused
 * `forbidden`, and the appeal is still `pending` afterwards.
 */
export function useDecideAppeal() {
  const queryClient = useQueryClient()
  const settle = () => {
    void queryClient.invalidateQueries({ queryKey: ['mod-queue'] })
    void queryClient.invalidateQueries({ queryKey: ['community-history'] })
    void queryClient.invalidateQueries({ queryKey: ['community-roster'] })
    void queryClient.invalidateQueries({ queryKey: ['boosted-feed'] })
    void queryClient.invalidateQueries({ queryKey: ['feed'] })
  }
  const call = async (fn: string, appealId: string, note: string | null) => {
    const { error } = await supabase
      .schema('civic_spaces')
      .rpc(fn, { p_appeal_id: appealId, p_reason_note: note })
    if (error) throw error
  }
  const uphold = useMutation<void, Error, { appealId: string; note: string | null }>({
    mutationFn: ({ appealId, note }) => call('uphold_appeal', appealId, note),
    onSuccess: settle,
  })
  const reject = useMutation<void, Error, { appealId: string; note: string | null }>({
    mutationFn: ({ appealId, note }) => call('reject_appeal', appealId, note),
    onSuccess: settle,
  })
  return { uphold, reject }
}

/**
 * File one.
 *
 * ⚠ No `noteWriteError`. That latch closes the composer page-wide on a `42501`
 * from RLS; this raises a named error from a DEFINER, and latching the app shut
 * because someone appealed twice would be a far worse answer than the sentence
 * the page already shows.
 */
export function useFileAppeal() {
  const queryClient = useQueryClient()
  return useMutation<string, Error, { actionId: string; statement: string | null }>({
    mutationFn: async ({ actionId, statement }) => {
      const { data, error } = await supabase
        .schema('civic_spaces')
        .rpc('file_appeal', { p_action_log_id: actionId, p_statement: statement })
      if (error) {
        // 🔴 THE UNIQUE CONSTRAINT IS THE DESIGN (one appeal per action), so a
        //    stale tab's second submit is an EXPECTED path -- and it surfaced as
        //    `duplicate key value violates unique constraint
        //    "appeals_action_log_id_key"` to someone who had just been removed
        //    from a community and was trying to contest it. The worst possible
        //    moment to show a person a database error.
        if (error.code === '23505' || /duplicate key/i.test(error.message)) {
          throw new Error('You have already appealed this. Empowered.vote has it.')
        }
        throw error
      }
      return data as string
    },
    onSuccess: (_id, { actionId }) => {
      void queryClient.invalidateQueries({ queryKey: ['moderation-action', actionId] })
      void queryClient.invalidateQueries({ queryKey: ['mod-queue'] })
    },
  })
}
