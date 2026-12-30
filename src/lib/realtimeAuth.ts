/**
 * When, and with which token, to open a Realtime `postgres_changes` subscription on a
 * `civic_spaces` table — the notification bell, and the two feed hooks.
 *
 * 🔴 Why this is its own module (2026-12-21). Production Postgres logged
 * `invalid column for filter recipient_id` from `realtime_subscription_manager_pub`
 * (57 times on 2026-12-16 alone, after both 8d24c51 and 35ec0c5). Realtime raises that
 * when the role in the socket's JWT cannot SELECT the filter column — i.e. when the join
 * runs as `anon`. The cause is in supabase-js, not in our SQL:
 *
 *   - Given the `accessToken` option, `createClient` calls it ONCE, at module load, and
 *     hands the result to `realtime.setAuth(token)` WITH an argument. realtime-js records
 *     an argument as a "manual" token and from then on never asks the callback again —
 *     not on connect, not on the 25 s heartbeat, not after a join.
 *   - Our callback answers the ANON KEY when there is no session yet (src/lib/supabase.ts).
 *     So every tab whose session arrived after that one call — the accounts API was briefly
 *     unreachable and `watchForRetry` succeeded later, another tab signed in, the start-up
 *     check lost a race — kept the anon key on the socket for the life of the page, and
 *     the bell subscribed as `anon` with a member's `recipient_id` filter.
 *   - The same freeze strands a member who DID load signed in: their JWT is never
 *     replaced, so once it expires every rejoin presents a dead token.
 *
 * The fix: before subscribing, call `realtime.setAuth()` with NO argument, which clears the
 * manual flag and puts Realtime on the same `freshAccessToken()` callback PostgREST uses —
 * the existing pattern for every civic_spaces read. Then subscribe only if what Realtime
 * now holds is a member's token: never the anon key, never the unsigned dev-guest token,
 * never nothing.
 *
 * A channel can fail two ways, and supabase-js reports both as CHANNEL_ERROR:
 *   - REFUSED: the server answered the join with an error (it arrives with an `Error`). The
 *     channel is closed for good — another join would only be refused again.
 *   - DROPPED: the socket went away (laptop sleep, lost wifi, heartbeat timeout; no `Error`),
 *     or the join timed out. The channel is closed and reopened after RETRY_MS.
 * 🔴 We reopen it ourselves rather than let realtime-js rejoin: its rejoin takes whatever the
 * token callback answers, which is the ANON KEY if the session check fails while the network
 * is still coming back. Every open here passes the member-token check.
 * Either way `onFallback` fires, and the bell polls its query while the tab is visible;
 * `onRecover` fires when a dropped channel is live again.
 *
 * Pure and dependency-injected so `npm run check:realtime-auth` can drive it in Node
 * against a mocked client; it imports nothing from the app.
 */

/** The slice of a SupabaseClient this needs — structurally satisfied by the real one. */
export interface RealtimeAuthLike {
  setAuth(token?: string | null): Promise<void>
  accessTokenValue: string | null
}

export interface ChannelLike {
  on(type: 'postgres_changes', filter: Record<string, unknown>, callback: () => void): ChannelLike
  subscribe(callback?: (status: string, err?: Error) => void): ChannelLike
}

export interface SupabaseRealtimeLike {
  realtime: RealtimeAuthLike
  channel(name: string): ChannelLike
  removeChannel(channel: ChannelLike): unknown
}

export interface MemberChannelOptions {
  client: SupabaseRealtimeLike
  /** Channel topic, e.g. `notifications-<userId>`. */
  name: string
  /** A table in `civic_spaces`. */
  table: string
  /** A postgres_changes filter, e.g. `recipient_id=eq.<userId>`. */
  filter: string
  /** The anon key: what the client's token callback answers when nobody is signed in. */
  anonKey: string
  /** True for a token that is not a member's (the unsigned dev-guest token). */
  isNonMemberToken: (token: string) => boolean
  /** A row matching the filter changed. */
  onChange: () => void
  /** Live updates are down (refused or dropped): poll instead, if it matters. */
  onFallback?: () => void
  /** A dropped channel is live again: stop polling, and refetch what was missed. */
  onRecover?: () => void
  /** Wait before reopening a dropped channel. */
  retryMs?: number
}

/** A token Realtime may present for a member: present, not the anon key, not dev-guest. */
export function isMemberToken(
  token: string | null | undefined,
  anonKey: string,
  isNonMemberToken: (token: string) => boolean,
): token is string {
  return !!token && token !== anonKey && !isNonMemberToken(token)
}

/**
 * Start watching. Resolves to a stop function; calling it before the promise settles is
 * handled by `stopped` (the effect cleanup can run before `setAuth` resolves).
 *
 * Returns `null` — and opens NOTHING — when there is no member token. It does not fall back
 * to polling in that case either: no token means no member to poll for, and the query's own
 * `enabled` already decides whether it runs.
 */
export async function startMemberChannel(
  opts: MemberChannelOptions,
  stopped: () => boolean = () => false,
): Promise<(() => void) | null> {
  const { client, name, table, filter, anonKey, isNonMemberToken, onChange, onFallback, onRecover } = opts
  const retryMs = opts.retryMs ?? RETRY_MS

  let ended = false
  let down = false
  let current: ChannelLike | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  const over = () => ended || stopped()

  const retryLater = () => {
    if (!over()) timer = setTimeout(() => void reopen(), retryMs)
  }

  // True when a channel was opened; false when there is no member token to open it with.
  const open = async (): Promise<boolean> => {
    // No argument: ask the token callback (freshAccessToken) and leave "manual" mode, so the
    // heartbeat keeps the socket's token current from here on.
    try {
      await client.realtime.setAuth()
    } catch {
      return false
    }
    if (over()) return false
    if (!isMemberToken(client.realtime.accessTokenValue, anonKey, isNonMemberToken)) return false

    const channel = client
      .channel(name)
      .on('postgres_changes', { event: '*', schema: 'civic_spaces', table, filter }, onChange)
    current = channel
    channel.subscribe((status, err) => {
      if (current !== channel) return
      if (status === 'SUBSCRIBED' && down) {
        down = false
        onRecover?.()
      }
      if (status !== 'CHANNEL_ERROR' && status !== 'TIMED_OUT') return

      current = null
      const refused = status === 'CHANNEL_ERROR' && err instanceof Error
      // Wait for the removal: client.channel(name) hands back the old channel until it is gone.
      const removed = Promise.resolve(client.removeChannel(channel)).catch(() => {})
      if (!refused) void removed.then(retryLater)
      if (!down) {
        down = true
        onFallback?.()
      }
    })
    return true
  }

  const reopen = async () => {
    if (!(await open())) retryLater()
  }

  if (!(await open())) return null

  return () => {
    if (ended) return
    ended = true
    clearTimeout(timer)
    const channel = current
    current = null
    if (channel) client.removeChannel(channel)
  }
}

/** How long to wait before reopening a dropped channel. */
export const RETRY_MS = 15_000

/** How often the bell polls when Realtime is unavailable, while the tab is visible. */
export const NOTIFICATION_POLL_MS = 45_000
