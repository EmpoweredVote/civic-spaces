import { createClient } from '@supabase/supabase-js'
import { freshAccessToken, refreshingFetch } from './auth'

// Placeholder fallbacks keep `npm run dev` from crashing on boot when there is
// no .env.local — the fixture data in src/lib/devMockData.ts then renders a
// populated dashboard with no backend at all. Any real deployment sets both;
// the warning makes a missing var loud rather than silent.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://placeholder.supabase.co'
export const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'placeholder-anon-key'

if (!import.meta.env.VITE_SUPABASE_URL || !import.meta.env.VITE_SUPABASE_ANON_KEY) {
  console.warn(
    'Supabase env vars are not set — running in local dev mode: forum content comes from ' +
      'src/lib/devMockData.ts, public data (officials, elections, meetings) from the live API.',
  )
}

// Supabase Third-Party Auth: the accounts JWT is presented directly. Supabase
// validates it against the configured JWKS from accounts.empowered.vote.
//
// 🔴 The token comes from memory (src/lib/auth.ts, security audit F6-04), never
// from localStorage. `freshAccessToken` asks the cookie for a new one when the held
// token has expired — an expired JWT is not a weaker credential, PostgREST rejects
// it with 401 on every request — and `refreshingFetch` retries a request once with
// a fresh token when PostgREST answers 401 anyway. A failed session check (server
// down) keeps the token: it never signs anyone out.
//
// 🔴 With no session the bearer is the ANON KEY, never ''. supabase-js sends the
// callback's value as-is, so '' went out as `Authorization: Bearer ` and PostgREST
// refused it — `401 PGRST301 Empty JWT` — on every request. That was harmless while
// every grant was `TO authenticated`; since Phase 18 it meant a signed-out visitor
// could not reach the four public RPCs at all, and saw "Failed to load posts" in
// production. The anon key is the token PostgREST maps to the `anon` role, which is
// exactly what holds EXECUTE on those four and nothing else. check:anon-read missed
// it because it calls PostgREST directly with the anon key, not through this client.
//
// 🔴 Realtime does NOT follow this callback on its own. createClient calls it once, at
// module load, and passes the answer to `realtime.setAuth(token)` as a fixed ("manual")
// token that realtime-js never refreshes — the anon key, whenever the session arrived
// later. `startNotificationWatch` (src/lib/realtimeNotifications.ts) calls
// `realtime.setAuth()` with no argument before it subscribes, which puts the socket back
// on this callback. Any future Realtime subscription must go through it, or do the same.
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  accessToken: async () => (await freshAccessToken()) || supabaseAnonKey,
  global: { fetch: refreshingFetch },
})
