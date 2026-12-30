#!/usr/bin/env node
/**
 * check:realtime-auth — Realtime opens a channel only on a member's own token.
 *
 * Production Postgres logged `invalid column for filter recipient_id` from
 * `realtime_subscription_manager_pub` (57× on 2026-12-16): the notification bell joined as
 * `anon`. src/lib/realtimeAuth.ts explains the cause; this pins both halves of it.
 *
 * Section 1 drives the REAL supabase-js (the installed version) with a mocked token source
 * and no network — a client is constructed, nothing connects. It reproduces the freeze: the
 * client hands Realtime its first token as a "manual" one, and the heartbeat's refresh then
 * ignores a session that arrives later. If a supabase-js upgrade fixes that upstream, 1b
 * goes red: re-read the header of realtimeAuth.ts before deleting anything.
 *
 * Section 2 drives the SHIPPED `startMemberChannel` against a mocked client: no channel
 * without a member token, and a member's channel is opened while Realtime holds that
 * member's own token.
 *
 * Section 3 is source text: every Realtime subscription goes through `useMemberChannel`.
 *
 * Pure — no server, no browser, no network. Runs in CI's "Guards (pure)" job.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { isMemberToken, startMemberChannel } from '../src/lib/realtimeAuth.ts'

let passed = 0
let failed = 0
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) passed += 1
  else failed += 1
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `\n     expected ${JSON.stringify(expected)}\n     got      ${JSON.stringify(actual)}`}`)
}
const tick = () => new Promise((r) => setTimeout(r, 0))

const ANON = 'anon-key-for-tests'
const MEMBER = 'member.jwt.A'
const MEMBER_ROTATED = 'member.jwt.B'
const DEV_GUEST = 'dev.guest.dev-signature'
const isDevGuest = (t) => t.endsWith('.dev-signature')

// ── 1. The real supabase-js: what Realtime is handed ────────────────────────
{
  let session = null // no session yet when the module loads — the common late-session case
  const client = createClient('https://example.invalid', ANON, {
    accessToken: async () => session || ANON, // the shape of src/lib/supabase.ts
  })
  await tick()
  await tick()
  check('1a construction hands Realtime the anon key when no session exists yet', client.realtime.accessTokenValue, ANON)

  session = MEMBER
  client.realtime._setAuthSafely('heartbeat') // exactly what the 25 s heartbeat calls
  await tick()
  await tick()
  check('1b BUG: a session arriving later never reaches Realtime (the token is frozen as manual)', client.realtime.accessTokenValue, ANON)

  await client.realtime.setAuth() // the fix: no argument
  check('1c setAuth() with no argument puts Realtime on the member token', client.realtime.accessTokenValue, MEMBER)

  session = MEMBER_ROTATED
  client.realtime._setAuthSafely('heartbeat')
  await tick()
  await tick()
  check('1d … and the heartbeat then follows a rotated token', client.realtime.accessTokenValue, MEMBER_ROTATED)

  // 1e — the fix drives the real client end to end; only `channel` is captured, so nothing connects.
  session = null
  const real = createClient('https://example.invalid', ANON, { accessToken: async () => session || ANON })
  await tick()
  session = MEMBER
  const seen = []
  const fakeChannel = { on: () => fakeChannel, subscribe: () => fakeChannel }
  const realWithCapture = {
    realtime: real.realtime,
    channel: (name) => {
      seen.push({ name, token: real.realtime.accessTokenValue })
      return fakeChannel
    },
    removeChannel: () => {},
  }
  await startMemberChannel({
    client: realWithCapture, name: 'notifications-u1', table: 'notifications', filter: 'recipient_id=eq.u1',
    anonKey: ANON, isNonMemberToken: isDevGuest, onChange: () => {},
  })
  check('1e with real supabase-js, the late-session member subscribes on their own token', seen, [{ name: 'notifications-u1', token: MEMBER }])
}

// ── 2. startMemberChannel against a mocked client ───────────────────────────
function mockClient(tokenFromCallback, { setAuthThrows = false, status = 'SUBSCRIBED', err } = {}) {
  const log = { channels: [], removed: 0, onArgs: null, tokenAtChannel: null }
  const realtime = {
    accessTokenValue: null,
    async setAuth(token) {
      if (setAuthThrows) throw new Error('boom')
      this.accessTokenValue = token ?? (await tokenFromCallback())
    },
  }
  const channel = {
    on(type, filter) {
      log.onArgs = { type, filter }
      return channel
    },
    subscribe(cb) {
      queueMicrotask(() => cb?.(status, err))
      return channel
    },
  }
  return {
    log,
    client: {
      realtime,
      channel(name) {
        log.channels.push(name)
        log.tokenAtChannel = realtime.accessTokenValue
        return channel
      },
      removeChannel() {
        log.removed += 1
      },
    },
  }
}
const base = (client, extra = {}) => ({
  client, name: 'notifications-u1', table: 'notifications', filter: 'recipient_id=eq.u1',
  anonKey: ANON, isNonMemberToken: isDevGuest, onChange: () => {}, ...extra,
})

for (const [label, token] of [['the anon key (signed out)', ANON], ['null', null], ['the dev-guest token', DEV_GUEST], ['an empty string', '']]) {
  const { client, log } = mockClient(async () => token)
  const stop = await startMemberChannel(base(client))
  check(`2a no channel when the token is ${label}`, { stop, channels: log.channels }, { stop: null, channels: [] })
}
{
  const { client, log } = mockClient(async () => MEMBER, { setAuthThrows: true })
  const stop = await startMemberChannel(base(client))
  check('2b no channel when setAuth fails', { stop, channels: log.channels }, { stop: null, channels: [] })
}
{
  const { client, log } = mockClient(async () => MEMBER)
  let fallback = 0
  const stop = await startMemberChannel(base(client, { onFallback: () => (fallback += 1) }))
  await tick()
  check('2c a member subscribes exactly once', log.channels, ['notifications-u1'])
  check('2d … while Realtime holds the member\'s own token', log.tokenAtChannel, MEMBER)
  check('2e … filtered to their own recipient_id in civic_spaces', log.onArgs, {
    type: 'postgres_changes', filter: { event: '*', schema: 'civic_spaces', table: 'notifications', filter: 'recipient_id=eq.u1' },
  })
  check('2f a healthy channel does not fall back to polling', fallback, 0)
  stop()
  stop()
  check('2g stop removes the channel once', log.removed, 1)
}
{
  const { client, log } = mockClient(async () => MEMBER, { status: 'CHANNEL_ERROR', err: new Error('refused') })
  let fallback = 0
  const stop = await startMemberChannel(base(client, { retryMs: 5, onFallback: () => (fallback += 1) }))
  await new Promise((r) => setTimeout(r, 40))
  stop()
  check('2h a REFUSED channel closes, starts polling, and is never retried',
    { opened: log.channels.length, removed: log.removed, fallback }, { opened: 1, removed: 1, fallback: 1 })
}
{
  const { client, log } = mockClient(async () => MEMBER)
  let stopped = false
  const p = startMemberChannel(base(client), () => stopped)
  stopped = true // the effect cleaned up while setAuth was in flight
  const stop = await p
  check('2i no channel if the effect was torn down before the token arrived', { stop, channels: log.channels }, { stop: null, channels: [] })
}
check('2j isMemberToken: member yes; anon / dev-guest / null no',
  [isMemberToken(MEMBER, ANON, isDevGuest), isMemberToken(ANON, ANON, isDevGuest), isMemberToken(DEV_GUEST, ANON, isDevGuest), isMemberToken(null, ANON, isDevGuest)],
  [true, false, false, false])

// ── 2k. A dropped connection, on the REAL supabase-js over a fake socket ─────
// supabase-js reports a drop as CHANNEL_ERROR too. Closing for good on that would end live
// updates for the rest of the visit after one laptop sleep.
{
  const sockets = []
  const joins = []
  class FakeSocket {
    readyState = 0
    constructor() {
      sockets.push(this)
      setTimeout(() => { this.readyState = 1; this.onopen?.({}) }, 0)
    }
    send(raw) {
      const [joinRef, ref, topic, event, payload] = JSON.parse(raw)
      let response = {}
      if (event === 'phx_join') {
        joins.push(payload.access_token)
        response = { postgres_changes: payload.config.postgres_changes.map((c, i) => ({ ...c, id: i + 1 })) }
      }
      setTimeout(() => this.onmessage?.({ data: JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response }]) }), 0)
    }
    close() { this.drop() }
    drop() {
      if (this.readyState === 3) return
      this.readyState = 3
      this.onclose?.({ code: 1006, wasClean: false })
    }
  }
  const wait = async (cond) => { for (let i = 0; i < 300 && !cond(); i++) await new Promise((r) => setTimeout(r, 10)) }
  let session = MEMBER
  const client = createClient('https://example.invalid', ANON, {
    accessToken: async () => session || ANON,
    realtime: { transport: FakeSocket },
  })
  const events = []
  const stop = await startMemberChannel(base(client, {
    retryMs: 20, onFallback: () => events.push('down'), onRecover: () => events.push('live'),
  }))
  await wait(() => joins.length === 1)
  await new Promise((r) => setTimeout(r, 30))
  check('2k the real client joins once on the member token', { joins, events }, { joins: [MEMBER], events: [] })

  session = null // the session check fails while the network is still coming back
  sockets.at(-1).drop()
  await new Promise((r) => setTimeout(r, 300))
  check('2l dropped with no session: polling starts, and nothing rejoins as anon', { joins, events }, { joins: [MEMBER], events: ['down'] })

  session = MEMBER_ROTATED
  await wait(() => events.length === 2)
  check('2m the session returns: live again, on the new member token', { joins, events }, { joins: [MEMBER, MEMBER_ROTATED], events: ['down', 'live'] })

  stop()
  await new Promise((r) => setTimeout(r, 100))
  check('2n after stop nothing rejoins', joins.length, 2)
  client.realtime.disconnect()
}

// ── 3. Every Realtime subscription goes through useMemberChannel ────────────
function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(f) ? [p] : []
  })
}
const allowed = new Set(['src/lib/realtimeAuth.ts'])
const bare = walk('src').filter((p) => !allowed.has(p.replaceAll('\\', '/')) && /\.channel\(|postgres_changes/.test(readFileSync(p, 'utf8')))
check('3a no bare supabase.channel / postgres_changes outside src/lib/realtimeAuth.ts', bare, [])
for (const f of ['src/hooks/useNotifications.ts', 'src/hooks/useRealtimeInvalidation.ts', 'src/hooks/useBoostedFeed.ts']) {
  check(`3b ${f} subscribes through useMemberChannel`, readFileSync(f, 'utf8').includes('useMemberChannel('), true)
}
{
  const n = readFileSync('src/hooks/useNotifications.ts', 'utf8')
  check('3c the bell polls only while Realtime is down (refetchInterval gated on it)', /refetchInterval:\s*polling\s*\?\s*NOTIFICATION_POLL_MS\s*:\s*false/.test(n), true)
  check('3d the bell still skips synthetic dev ids before any work', n.includes('!isSyntheticUserId(userId)'), true)
}

console.log(`\n${passed} PASS / ${failed} FAIL`)
process.exit(failed ? 1 : 0)
