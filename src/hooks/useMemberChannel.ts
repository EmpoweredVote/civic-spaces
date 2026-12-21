import { useEffect, useRef } from 'react'
import { supabase, supabaseAnonKey } from '../lib/supabase'
import { isDevGuestToken } from '../lib/auth'
import { startMemberChannel } from '../lib/realtimeAuth'

export interface MemberChannelSpec {
  name: string
  table: string
  filter: string
}

/**
 * A Realtime row-change subscription on a `civic_spaces` table, opened only on a
 * member's own token. Pass `null` to open nothing. 🔴 Every Realtime subscription in this app
 * goes through here — see src/lib/realtimeAuth.ts for why a subscription opened directly on the client ran
 * as `anon` in production.
 */
export function useMemberChannel(
  spec: MemberChannelSpec | null,
  onChange: () => void,
  onFallback?: () => void,
): void {
  // Latest callbacks without re-subscribing on every render.
  const handlers = useRef({ onChange, onFallback })
  handlers.current = { onChange, onFallback }

  const name = spec?.name ?? null
  const table = spec?.table ?? null
  const filter = spec?.filter ?? null

  useEffect(() => {
    if (!name || !table || !filter) return

    let stopped = false
    let stop: (() => void) | null = null
    void startMemberChannel(
      {
        client: supabase,
        name,
        table,
        filter,
        anonKey: supabaseAnonKey,
        isNonMemberToken: isDevGuestToken,
        onChange: () => handlers.current.onChange(),
        onFallback: () => {
          if (!stopped) handlers.current.onFallback?.()
        },
      },
      () => stopped,
    ).then((fn) => {
      if (stopped) fn?.()
      else stop = fn
    })

    return () => {
      stopped = true
      stop?.()
    }
  }, [name, table, filter])
}
