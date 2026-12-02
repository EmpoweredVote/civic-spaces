import { useEffect, useSyncExternalStore } from 'react'
import { triggerSliceAssignment } from '../lib/sliceAssignment'
import {
  getAuthSnapshot,
  initAuth,
  loginUrl,
  pollSession,
  setOnSignedIn,
  subscribeAuth,
  type AuthSnapshot,
} from '../lib/auth'

// NOTE: assignment here is a best-effort head start on sign-in, NOT the guarantee.
// It runs once per page load, on the first signed-in answer from the cookie, and a
// member can set their address long after that. useEnsureSlices owns the guarantee: it re-asks whenever a
// signed-in member turns out to have no spaces.
setOnSignedIn(() => triggerSliceAssignment())

/**
 * The signed-in state, shared by every caller.
 *
 * 🔴 The token itself lives in memory in src/lib/auth.ts (security audit F6-04),
 * never in localStorage. This hook only reads the one shared store there:
 * useAuth() is mounted by ~10 components at once, and they all see the same
 * answer from the same single start-up check, and flip together when it changes.
 *
 * `isLoading` is true until that first check finishes. Render no signed-out UI
 * (welcome screen, "Log in") while it is true.
 */
export function useAuth(): AuthSnapshot & { loginUrl: string } {
  const authState = useSyncExternalStore(subscribeAuth, getAuthSnapshot, getAuthSnapshot)

  useEffect(() => {
    void initAuth()
  }, [])

  // The 60s session poll, ONE per page however many components call useAuth().
  useEffect(() => {
    if (!authState.isAuthenticated) return
    return startPolling()
  }, [authState.isAuthenticated])

  return { ...authState, loginUrl }
}

/**
 * Cross-app sign-out sync and token renewal: ask the cookie every 60s while the
 * tab is visible. A 401 (signed out in another app, or the session lapsed) flips
 * every component to signed-out in place, through the shared store. A network
 * error or 5xx is indeterminate and changes nothing; the next tick retries.
 *
 * Reference-counted so N mounted useAuth() instances run one interval, not N.
 */
let pollers = 0
let pollTimer: ReturnType<typeof setInterval> | null = null

function startPolling(): () => void {
  pollers += 1
  if (pollTimer === null) {
    pollTimer = setInterval(() => {
      if (document.visibilityState !== 'visible') return
      void pollSession()
    }, 60_000)
  }
  return () => {
    pollers -= 1
    if (pollers === 0 && pollTimer !== null) {
      clearInterval(pollTimer)
      pollTimer = null
    }
  }
}
