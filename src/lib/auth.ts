import {
  accountsApiBase,
  createAccessTokenHolder,
  purgeStoredTokens,
  sessionFromCookie,
  signOutSession,
  takeHashToken,
} from '@empoweredvote/ev-ui/session'

/**
 * 🔴 THE ACCESS TOKEN IS KEPT IN MEMORY ONLY (security audit F6-04).
 *
 * It used to live in localStorage as `cs_token`, where any script on the page
 * could copy it. The accounts API keeps the session in an httpOnly cookie that no
 * script can read, and `/api/auth/session` trades that cookie for a fresh token.
 * So this page asks the cookie on load, on a 401 and on the 60s poll, and stores
 * nothing. Never write the token to localStorage or sessionStorage again, and
 * never read it from anywhere but `getAccessToken()`.
 *
 * This module is the single source of the signed-in state. `useAuth()` is called
 * by many components at once; they all read the one store below, and the
 * start-up check runs once per page, not once per component.
 *
 * Local dev, no setup: the `/api` proxy in vite.config.ts (ev-ui `liveApiProxy`)
 * stores the live sign-in cookie for localhost, and "Sign in" opens the local
 * copy of the sign-in page (`/dev-sign-in`, src/main.tsx). The `dev-guest`
 * fallback still exists for a fresh clone; a real cookie session always wins
 * over it.
 */

/** Keys older builds stored the token under. Deleted from both storage areas on load. */
export const LEGACY_TOKEN_KEYS = ['cs_token']

const LIVE_LOGIN_URL = `https://accounts.empowered.vote/login?redirect=${encodeURIComponent('https://civicspaces.empowered.vote')}`

/**
 * True only under `npm run dev`. Read directly, NOT through a try/catch helper
 * like devMockData.ts's devBuild(): Vite replaces `import.meta.env.DEV` with a
 * literal, and only a bare literal lets the build drop the dev branches below
 * (the `/dev-sign-in` URL) from the production bundle. A try/catch wrapper kept
 * them in. This module is only ever loaded through Vite.
 */
const IS_DEV: boolean = import.meta.env.DEV

const SESSION_API_BASE = accountsApiBase(IS_DEV)

/**
 * The in-memory token. `refresh()` is single-flight: a burst of 401s from many
 * hooks shares one session check. A 401 from the check clears the token; a 5xx
 * or network failure KEEPS it — a server error never signs anyone out. Each check
 * gives up after 3s and is retried once, so it gates first paint for at most ~7s
 * (it answered in 173–520ms against production on 2026-11-23).
 */
export const session = createAccessTokenHolder({ apiBase: SESSION_API_BASE })

/** The sign-in page: the real one in production, the local copy in dev. */
export const loginUrl: string = IS_DEV
  ? `/dev-sign-in?redirect=${encodeURIComponent(safeOrigin() + '/')}`
  : LIVE_LOGIN_URL

function safeOrigin(): string {
  try {
    return window.location.origin
  } catch {
    return ''
  }
}

// ── Identity ────────────────────────────────────────────────────────────────

function decodePayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const payload = parts[1]
    if (!payload) return null
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=')
    return JSON.parse(atob(padded)) as Record<string, unknown>
  } catch {
    return null
  }
}

/**
 * The member's INTERNAL user id — the one civic_spaces rows are keyed on.
 *
 * 🔴 NOT simply `sub`. The accounts platform accepts tokens from two issuers since the
 * WorkOS AuthKit cutover on 2026-08-28 (ev-accounts decision 0002), and they name the
 * same person differently. From ev-accounts backend/src/lib/tokenIdentity.ts:
 *
 *     Supabase `sub` is the internal UUID; WorkOS `sub` is a WorkOS id (`user_01…`).
 *
 * A WorkOS token carries the internal UUID in `external_id`. Reading `sub` alone meant a
 * WorkOS-issued member queried `user_id=eq.user_01M…`, matched nothing, and sat on
 * "Setting up your civic spaces…" forever — an empty membership list looks exactly like
 * a brand-new account, so useEnsureSlices kept trying to assign someone who was already
 * assigned.
 *
 * Kept deliberately identical in shape to civic_spaces.current_user_id() in the database
 * (20260902010000_resolve_workos_identity.sql). If these two ever disagree about who the
 * caller is, the frontend asks for rows that RLS will not return, and the failure looks
 * like missing data rather than an identity bug. Change them together.
 *
 * An unlinked WorkOS account (no external_id) falls through to its WorkOS sub, which
 * matches no row — fail-closed, and the same answer the database gives.
 */
export function decodeUserId(token: string): string | null {
  const decoded = decodePayload(token)
  if (!decoded) return null

  const externalId = decoded['external_id']
  if (typeof externalId === 'string' && externalId !== '') return externalId

  const sub = decoded['sub']
  return typeof sub === 'string' ? sub : null
}

/** True when the token is malformed, has no `exp`, or is past it. */
export function isTokenExpired(token: string): boolean {
  const decoded = decodePayload(token)
  if (!decoded) return true
  const exp = decoded['exp']
  if (typeof exp !== 'number') return true
  return Date.now() / 1000 > exp
}

// ── Dev-only modes ──────────────────────────────────────────────────────────

export const DEV_GUEST_ID = 'dev-guest'

const SIGNED_OUT_STORAGE_KEY = 'cs_signed_out'

/**
 * Dev-only: has this window asked to be a signed-out visitor?
 *
 * `?signedout=1` sets it, and sessionStorage remembers it (a flag, never a
 * token). The stored half is load-bearing: wouter drops the query string the
 * moment it navigates to /post/:postId or /profile/:userId, so a flag read only
 * from location.search would silently sign the visitor back in mid-walk. Session
 * scope rather than local, for the same reason cs_dev_place is — the choice
 * should not outlive the window, and a fresh tab is signed in again.
 *
 * Every window / sessionStorage access is guarded, the way resolveDevPlace() in
 * devMockData.ts guards its own: a private window throws, and the privacy-minded
 * visitor this flag exists to simulate is the one most likely to be in one.
 */
function isDevSignedOut(): boolean {
  if (!IS_DEV) return false
  let requested: string | null = null
  try {
    requested = new URLSearchParams(window.location.search).get('signedout')
  } catch {
    requested = null
  }
  if (requested === '1') {
    try {
      window.sessionStorage.setItem(SIGNED_OUT_STORAGE_KEY, '1')
    } catch {
      /* private window — the choice just does not survive navigation */
    }
    return true
  }
  try {
    return window.sessionStorage.getItem(SIGNED_OUT_STORAGE_KEY) === '1'
  } catch {
    /* private window */
    return false
  }
}

function b64url(obj: Record<string, unknown>): string {
  return btoa(JSON.stringify(obj)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
}

/**
 * An unsigned, local-only token for previewing the signed-in experience with
 * `npm run dev` and no account (a fresh clone, or `?dev=1`).
 *
 * It is not a credential and cannot become one: `alg: 'none'` with a stub
 * signature is rejected by PostgREST and by both verifiers. Its only job is to
 * carry the reserved `dev-guest` id, which src/lib/devMockData.ts recognises
 * and answers with fixture data. A real Supabase user id can never collide
 * with that string. Held in memory like a real token, never stored.
 */
function createDevFallbackToken(): string {
  const header = b64url({ alg: 'none', typ: 'JWT' })
  const payload = b64url({ sub: DEV_GUEST_ID, exp: Math.floor(Date.now() / 1000) + 31536000 })
  return `${header}.${payload}.dev-signature`
}

function wantsDevGuest(): boolean {
  if (!IS_DEV) return false
  try {
    return (
      new URLSearchParams(window.location.search).get('dev') === '1' ||
      !import.meta.env.VITE_SUPABASE_URL
    )
  } catch {
    return false
  }
}

/** The dev-guest token gets no refresh: the cookie cannot vouch for it, and a 401 for it is expected. */
export function isDevGuestToken(token: string | null): boolean {
  return !!token && decodeUserId(token) === DEV_GUEST_ID && token.endsWith('.dev-signature')
}

// ── The shared signed-in state ──────────────────────────────────────────────

export interface AuthSnapshot {
  userId: string | null
  isAuthenticated: boolean
  /**
   * True until the first session check finishes. Callers show no signed-out UI
   * (welcome screen, "Log in") while it is true, so a signed-in member never sees
   * it flash.
   */
  isLoading: boolean
}

let snapshot: AuthSnapshot = { userId: null, isAuthenticated: false, isLoading: true }
const listeners = new Set<() => void>()

function publish(next: AuthSnapshot): void {
  if (
    next.userId === snapshot.userId &&
    next.isAuthenticated === snapshot.isAuthenticated &&
    next.isLoading === snapshot.isLoading
  ) {
    return
  }
  snapshot = next
  listeners.forEach((fn) => fn())
}

export function getAuthSnapshot(): AuthSnapshot {
  return snapshot
}

export function subscribeAuth(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

const SIGNED_OUT: AuthSnapshot = { userId: null, isAuthenticated: false, isLoading: false }

// The token changed outside start-up: a refresh replaced it, or a 401 from the
// session check cleared it. Every useAuth() reads the one store, so every
// component flips at once — no stale instance keeps querying with a dead id.
session.subscribe((token) => {
  if (snapshot.isLoading) return
  const userId = token ? decodeUserId(token) : null
  publish(userId ? { userId, isAuthenticated: true, isLoading: false } : SIGNED_OUT)
})

/** The access token to present, or null. The only way to read it. */
export function getAccessToken(): string | null {
  return session.get()
}

type AuthStatus = 'authenticated' | 'signed_out' | 'unavailable'

let ready: Promise<AuthStatus> | null = null
let onSignedIn: ((token: string) => void) | null = null

/**
 * Register what happens when a member is signed in (slice assignment). It runs
 * once per page load, on the first `authenticated` answer from the cookie, for a
 * real session only (not dev-guest). That used to be the `#access_token=`
 * hand-off, which no longer exists (audit F6-05), so it now costs one idempotent
 * POST per signed-in page load. useEnsureSlices is the guarantee; this is a head
 * start.
 */
export function setOnSignedIn(fn: (token: string) => void): void {
  onSignedIn = fn
}

/**
 * Start-up, once per page. Every caller shares the one check.
 *
 *  0. delete any token an older build stored (both storage areas);
 *  1. dev `?signedout=1`: this window is a visitor (checked first — it can only
 *     REMOVE a session, so there is nothing it can mask);
 *  2. ask the cookie. A `#access_token=` in the address is stripped and NEVER
 *     used (audit F6-05): a fragment carries no proof of who put it there, so a
 *     link holding someone else's token would sign the visitor into that
 *     account;
 *  3. on the first `authenticated` answer, the slice-assignment head start;
 *  4. dev only, and last so a real session always wins: the dev-guest fallback.
 */
export function initAuth(): Promise<AuthStatus> {
  ready ??= (async (): Promise<AuthStatus> => {
    purgeStoredTokens(LEGACY_TOKEN_KEYS)
    // Strip only: the return value is ignored on purpose (see step 2 above).
    takeHashToken()
    listenForOtherTabs()

    if (isDevSignedOut()) {
      publish(SIGNED_OUT)
      return 'signed_out'
    }

    const result = await session.refresh()
    if (result.status === 'authenticated') {
      const userId = decodeUserId(result.accessToken)
      if (userId) {
        publish({ userId, isAuthenticated: true, isLoading: false })
        onSignedIn?.(result.accessToken)
        // A tab that loads signed in may be the end of a sign-in (the accounts
        // site sends the visitor back here). Tell the other open tabs, so a
        // signed-out one asks the cookie now instead of waiting for a reload.
        announce('signed-in')
        return 'authenticated'
      }
      session.clear()
    }

    if (wantsDevGuest()) {
      session.set(createDevFallbackToken())
      publish({ userId: DEV_GUEST_ID, isAuthenticated: true, isLoading: false })
      return 'authenticated'
    }

    // Signed out, or the accounts API was unreachable. Show the visitor UI either
    // way — never redirect a visitor landing on a public page — and, when it was
    // unreachable, ask again when the tab comes back or the network returns.
    publish(SIGNED_OUT)
    if (result.status === 'unavailable') watchForRetry()
    return result.status === 'unavailable' ? 'unavailable' : 'signed_out'
  })()
  return ready
}

// ── Sign-out, and the other open tabs ───────────────────────────────────────

/**
 * What one tab tells the others: that the visitor signed in or out. NEVER the
 * token, and nothing else — a receiving tab asks the httpOnly cookie
 * (`/api/auth/session`) for the truth itself. A tab listens on a
 * BroadcastChannel, or, in a browser without one, on the `storage` event of
 * `cs_auth_signal`; that key holds only the word and a time, so every write
 * fires the event even when the word repeats.
 */
type TabSignal = 'signed-in' | 'signed-out'
const CHANNEL_NAME = 'cs-auth'
const SIGNAL_STORAGE_KEY = 'cs_auth_signal'

let channel: BroadcastChannel | null = null
let listening = false

function isTabSignal(value: unknown): value is TabSignal {
  return value === 'signed-in' || value === 'signed-out'
}

function announce(signal: TabSignal): void {
  if (channel) {
    try {
      channel.postMessage(signal)
    } catch {
      /* the channel closed with the page */
    }
    return
  }
  try {
    window.localStorage.setItem(SIGNAL_STORAGE_KEY, `${signal}:${Date.now()}`)
  } catch {
    /* private window: other tabs catch up on their next session check */
  }
}

function listenForOtherTabs(): void {
  if (listening || typeof window === 'undefined') return
  listening = true
  if (typeof BroadcastChannel === 'function') {
    try {
      channel = new BroadcastChannel(CHANNEL_NAME)
      channel.onmessage = (event: MessageEvent) => {
        if (isTabSignal(event.data)) void recheckAfterSignal()
      }
      return
    } catch {
      channel = null
    }
  }
  window.addEventListener('storage', (event) => {
    if (event.key !== SIGNAL_STORAGE_KEY || !event.newValue) return
    if (isTabSignal(event.newValue.split(':')[0])) void recheckAfterSignal()
  })
}

/**
 * Another tab signed in or out: ask the cookie again. Its answer decides, so a
 * stray or repeated signal can never sign anyone in or out by itself. A 5xx or
 * network failure changes nothing, as everywhere else.
 */
async function recheckAfterSignal(): Promise<void> {
  if (snapshot.isLoading) return // the start-up check is about to answer anyway
  if (isDevSignedOut()) return
  if (isDevGuestToken(session.get())) {
    // Dev only: a real session replaces the dev-guest one; a 401 must NOT
    // clear it (the cookie cannot vouch for it), so the holder's refresh is not used.
    const result = await sessionFromCookie({ apiBase: SESSION_API_BASE })
    if (result.status === 'authenticated' && decodeUserId(result.accessToken)) session.set(result.accessToken)
    return
  }
  await session.refresh()
}

export type SignOutResult = 'signed_out' | 'still_signed_in'

/**
 * Sign out of Empowered Vote from this page: ask the accounts API to end the
 * session (`POST /auth/logout` with `credentials: 'include'`, so its reply can
 * clear the httpOnly cookie — the same call Civic Trivia makes), then drop the
 * in-memory token and tell the other open tabs.
 *
 * The cookie is asked once more before this tab shows the visitor as signed
 * out. If it still answers with a session, the sign-out did not happen (the
 * request failed), and pretending otherwise would leave the visitor signed in
 * on a computer they think they have left; so nothing changes and the caller
 * says so. If the cookie cannot be reached, the token is dropped anyway: the
 * visitor asked to leave.
 */
export async function signOut(): Promise<SignOutResult> {
  const held = session.get()
  if (held && !isDevGuestToken(held)) {
    await signOutSession({ apiBase: SESSION_API_BASE, accessToken: held })
    const check = await sessionFromCookie({ apiBase: SESSION_API_BASE })
    if (check.status === 'authenticated') return 'still_signed_in'
  }
  session.clear()
  publish(SIGNED_OUT)
  announce('signed-out')
  return 'signed_out'
}

function watchForRetry(): void {
  if (typeof window === 'undefined') return
  const retry = async () => {
    if (document.visibilityState !== 'visible') return
    const result = await session.refresh()
    if (result.status === 'unavailable') return
    window.removeEventListener('online', retry)
    document.removeEventListener('visibilitychange', retry)
  }
  window.addEventListener('online', retry)
  document.addEventListener('visibilitychange', retry)
}

/**
 * The 60s poll: ask the cookie again while signed in. It renews a token before
 * it expires, and a 401 (signed out elsewhere, or the session lapsed) flips every
 * component to signed-out in place. A 5xx or network failure changes nothing.
 * Never for dev-guest — the cookie cannot vouch for it.
 */
export async function pollSession(): Promise<void> {
  if (isDevGuestToken(session.get())) return
  await session.refresh()
}

/**
 * A token worth presenting now: the held one, or — if it has expired — a fresh
 * one from the cookie first. Null when there is no session, and null (present
 * nothing) when the held token has expired and the cookie could not be reached:
 * an expired JWT is refused with 401 on every request, so re-presenting it only
 * turns each query into a 401. The token is still KEPT in that case — a failed
 * check never signs anyone out — and the next request asks again.
 */
export async function freshAccessToken(): Promise<string | null> {
  await initAuth()
  const token = session.get()
  if (!token || isDevGuestToken(token) || !isTokenExpired(token)) return token
  const result = await session.refresh()
  return result.status === 'authenticated' ? result.accessToken : null
}

function bearerOf(headers: HeadersInit | undefined): string | null {
  const value = new Headers(headers).get('Authorization')
  return value?.startsWith('Bearer ') ? value.slice(7) : null
}

/**
 * fetch, with one retry on a 401: get a fresh token from the cookie and send the
 * request again with it. Used by supabase-js (`global.fetch`) and by
 * `authFetch`. Only a request that carried the member's token is retried — an
 * anonymous one has nothing to refresh. If the session check fails (server
 * down), the original 401 is returned and the token is kept.
 */
export const refreshingFetch: typeof fetch = async (input, init) => {
  const res = await fetch(input, init)
  if (res.status !== 401) return res
  const sent = bearerOf(init?.headers)
  const held = session.get()
  // Only a request that carried THIS member's token: the anon key, the dev-guest
  // token and a signed-out page have nothing the cookie can renew.
  if (!sent || !held || isDevGuestToken(sent)) return res
  const sentId = decodeUserId(sent)
  if (!sentId || sentId !== decodeUserId(held)) return res

  // A concurrent refresh may already have replaced the token; use that one.
  let next = held !== sent ? held : null
  if (!next) {
    const refreshed = await session.refresh()
    if (refreshed.status !== 'authenticated') return res
    next = refreshed.accessToken
  }
  const headers = new Headers(init?.headers)
  headers.set('Authorization', `Bearer ${next}`)
  return fetch(input, { ...init, headers })
}

/**
 * Authenticated fetch for the ev-accounts member APIs (representatives, compass
 * answers, the account record, slice assignment): presents the in-memory token
 * and retries once on a 401 with a fresh one.
 */
export async function authFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const token = await freshAccessToken()
  const headers = new Headers(init.headers)
  if (token) headers.set('Authorization', `Bearer ${token}`)
  return refreshingFetch(url, { ...init, headers })
}
