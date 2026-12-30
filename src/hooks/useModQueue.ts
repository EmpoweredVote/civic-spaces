import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../lib/supabase'
import type { ModQueueItem, ModAction } from '../types/database'
import { isSyntheticUserId } from '../lib/devMockData'

const ACTION_MESSAGES: Record<ModAction, string> = {
  remove: 'Content removed',
  dismiss: 'Flags dismissed',
  warn: 'Warning sent',
  suspend: 'User suspended',
}

/**
 * ⚠ NO FIXTURE BRANCH HERE, ON PURPOSE. The queue is reachable on a fresh clone
 * through `src/dev/ModHarness.tsx`, which SEEDS React Query's cache from
 * `src/mocks/modQueue.ts` rather than faking a network layer -- so the hook stays
 * one code path and the harness exercises the real one. Adding a second fallback
 * here would be two fixture sets to keep in step.
 *
 * ⚠ refetchInterval 30s is why the SERVER logs a queue read ONCE PER COMMUNITY
 *   PER UTC DAY rather than once per call: a row per poll is 2,880 a day per
 *   moderator, burying the removals the trail exists to show.
 */
export function useModQueue(filters?: { status?: string; category?: string }) {
  return useQuery({
    queryKey: ['mod-queue', filters],
    staleTime: 0,
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.schema('civic_spaces').rpc('get_mod_queue', {
        p_status: filters?.status ?? 'pending',
        p_category: filters?.category ?? null,
      })
      if (error) throw error
      return (data ?? []) as ModQueueItem[]
    },
  })
}

export function useIsModerator(userId: string | null) {
  return useQuery({
    queryKey: ['is-moderator', userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase
        .schema('civic_spaces')
        .from('moderators')
        .select('user_id')
        .eq('user_id', userId!)
        .maybeSingle()
      if (error) throw error
      return data !== null
    },
  })
}

/**
 * Does this member hold the super-admin tier?
 *
 * 🔴 TWO HOOKS, NOT ONE WITH A PARAMETER. useIsModerator asks "may they work the
 * platform queue"; this asks "may they create a community and read inside any of
 * them". Chris holds the second, chrisandrewsedu does not (design §8.1), and the
 * call sites gate different things — collapsing them into one hook with a flag is
 * how the wider answer ends up reused at the narrower gate.
 *
 * ⚠ This is a CONVENIENCE for the UI, never the gate. Every privileged write is
 * refused inside its own SECURITY DEFINER function, which re-reads this column
 * under civic_spaces.current_user_id(). A hidden button is not an authorisation.
 */
export function useIsSuperAdmin(userId: string | null) {
  return useQuery({
    queryKey: ['is-super-admin', userId],
    enabled: !!userId,
    queryFn: async () => {
      // The reserved dev id, so the console renders on a fresh clone. The id is
      // the boundary, not an environment check: a real Supabase user id is a
      // UUID and cannot collide with 'dev-guest', which is why every other
      // fixture fallback in this app is gated the same way.
      if (isSyntheticUserId(userId)) return true

      const { data, error } = await supabase
        .schema('civic_spaces')
        .from('moderators')
        .select('user_id, is_super_admin')
        .eq('user_id', userId!)
        .maybeSingle()
      if (error) throw error
      return data?.is_super_admin === true
    },
  })
}

export function useModAction() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (vars: {
      p_action: ModAction
      p_content_id?: string
      p_content_type?: 'post' | 'reply'
      p_user_id?: string
      p_notes?: string
    }) => {
      const { error } = await supabase.schema('civic_spaces').rpc('mod_action', {
        p_action: vars.p_action,
        p_content_id: vars.p_content_id ?? null,
        p_content_type: vars.p_content_type ?? 'post',
        p_user_id: vars.p_user_id ?? null,
        p_notes: vars.p_notes ?? null,
      })
      if (error) throw error
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ['mod-queue'] })
      qc.invalidateQueries({ queryKey: ['feed'] })
      qc.invalidateQueries({ queryKey: ['boosted-feed'] })
      toast.success(ACTION_MESSAGES[vars.p_action])
    },
    onError: () => {
      toast.error('Action failed')
    },
  })
}
