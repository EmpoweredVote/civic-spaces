import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { supabase } from '../lib/supabase'
import { NOTIFICATION_POLL_MS } from '../lib/realtimeAuth'
import { useMemberChannel } from './useMemberChannel'
import { useAuth } from './useAuth'
import { isSyntheticUserId } from '../lib/devMockData'
import type { Notification } from '../types/database'

// ---- useNotifications ----

interface UseNotificationsResult {
  notifications: Notification[]
  unreadCount: number
  isLoading: boolean
}

export function useNotifications(): UseNotificationsResult {
  const { userId } = useAuth()
  const queryClient = useQueryClient()

  // Realtime, on the member's own token — or polling when Realtime cannot be used.
  // 🔴 Read src/lib/realtimeAuth.ts before changing this: supabase-js froze the
  // socket's token at module load (often the anon key), and every join then ran as `anon`
  // and was refused with "invalid column for filter recipient_id" in the Postgres log.
  // Synthetic ids (the ?dev=1 session) are skipped before any work; the watch itself also
  // refuses the unsigned dev-guest token and the anon key.
  const [polling, setPolling] = useState(false)
  useEffect(() => setPolling(false), [userId])

  useMemberChannel(
    userId && !isSyntheticUserId(userId)
      ? { name: `notifications-${userId}`, table: 'notifications', filter: `recipient_id=eq.${userId}` }
      : null,
    () => {
      queryClient.invalidateQueries({ queryKey: ['notifications', userId] })
    },
    () => setPolling(true),
    () => setPolling(false),
  )

  const { data, isLoading } = useQuery<Notification[]>({
    queryKey: ['notifications', userId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('civic_notifications')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(50)

      if (error) throw error
      return (data ?? []) as Notification[]
    },
    enabled: !!userId,
    staleTime: 30_000,
    // Only while Realtime is down for this member; TanStack Query pauses an interval
    // while the tab is hidden (refetchIntervalInBackground defaults to false).
    refetchInterval: polling ? NOTIFICATION_POLL_MS : false,
  })

  const notifications = data ?? []
  const rawUnread = notifications.filter((n) => !n.is_read).length
  const unreadCount = Math.min(rawUnread, 99)

  return { notifications, unreadCount, isLoading }
}

// ---- useMarkNotificationRead ----

export function useMarkNotificationRead() {
  const { userId } = useAuth()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (notificationId: string) => {
      const { error } = await supabase
        .schema('civic_spaces')
        .from('notifications')
        .update({ is_read: true })
        .eq('id', notificationId)

      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications', userId] })
    },
    // This mutation failed silently in production for months: `authenticated` held SELECT and
    // no UPDATE on the table, so PostgREST refused every call, the mutation rejected, and with
    // no onError nothing reached the member — the badge simply never cleared. Say so out loud.
    onError: () => {
      toast.error('Could not mark that as read')
    },
  })
}

// ---- useMarkAllNotificationsRead ----

export function useMarkAllNotificationsRead() {
  const { userId } = useAuth()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async () => {
      if (!userId) throw new Error('Not authenticated')

      const { error } = await supabase
        .schema('civic_spaces')
        .from('notifications')
        .update({ is_read: true })
        .eq('is_read', false)
        .eq('recipient_id', userId)

      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications', userId] })
    },
    onError: () => {
      toast.error('Could not mark all as read')
    },
  })
}
