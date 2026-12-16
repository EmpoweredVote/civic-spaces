/**
 * THROWAWAY visual harness for the Friends panel — not part of the app.
 *
 * The real panel only renders for a signed-in member (AppShell gates it on
 * `isAuthenticated`) and reads civic_spaces.friendships, so its states cannot be
 * reached on localhost without a real account and real friends. `FriendsPanel`
 * is presentational and takes its data as props, so this page mounts it on the
 * mock profiles in src/mocks/friends.ts and the light/dark x desktop/mobile
 * check runs with no credentials and no member data.
 *
 * 🔴 ONE CASE PER PAGE, chosen with `?case=<key>`, and nothing is scaled. The
 * first draft of this harness put all five in boxes down one page, which meant
 * `transform` containers for a `fixed` panel and a `max-h-[88vh]` measured
 * against the viewport rather than the box — so every case was clipped top and
 * bottom and the clipping looked like the design. A panel this size has to be
 * shot at the size it actually opens at.
 *
 * Served at /friends-harness.html in dev only; `vite build` never sees it.
 */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../index.css'
import { FriendsPanel } from '../components/FriendsList'
import { MOCK_FRIENDS, MOCK_REQUESTS } from '../mocks/friends'
import type { FriendProfile } from '../hooks/useFriends'

const noop = () => {}

type Case = {
  key: string
  label: string
  friends: FriendProfile[]
  pendingReceived: FriendProfile[]
  isLoading?: boolean
  error?: Error | null
  onOpenDirectory?: () => void
}

/** Keys are the screenshot filenames — keep them in step with shoot-friends.mjs. */
export const CASES: Case[] = [
  {
    key: 'requests',
    label: 'Requests waiting + a full list (the filter appears above 6 friends)',
    friends: MOCK_FRIENDS,
    pendingReceived: MOCK_REQUESTS,
  },
  {
    key: 'friends',
    label: 'Friends only — no requests, so no coral and no filter',
    friends: MOCK_FRIENDS.slice(0, 3),
    pendingReceived: [],
  },
  {
    key: 'empty',
    label: 'Empty — the action only renders when AppShell passes onOpenDirectory',
    friends: [],
    pendingReceived: [],
    onOpenDirectory: noop,
  },
  {
    key: 'loading',
    label: 'Loading — skeleton, matching FeedSkeleton',
    friends: [],
    pendingReceived: [],
    isLoading: true,
  },
  {
    key: 'error',
    label: 'Error — says so and stops, never an empty list',
    friends: [],
    pendingReceived: [],
    error: new Error('harness: simulated read failure'),
  },
]

function Index() {
  return (
    <div className="mx-auto max-w-xl p-6">
      <p className="mb-4 rounded bg-brand-yellow px-3 py-2 text-sm font-semibold text-gray-900">
        Friends panel harness. Mock profiles from src/mocks/friends.ts — no member data.
      </p>
      <ul className="space-y-2">
        {CASES.map((c) => (
          <li key={c.key}>
            <a
              href={`/friends-harness.html?case=${c.key}`}
              className="text-sm font-medium text-brand underline dark:text-brand-light"
            >
              {c.key}
            </a>
            <span className="ml-2 text-sm text-gray-600 dark:text-gray-400">{c.label}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Harness() {
  const key = new URLSearchParams(window.location.search).get('case')
  const c = CASES.find((x) => x.key === key)
  if (!c) return <Index />

  return (
    <>
      {/* Something behind the backdrop, or the blur and the scrim have nothing to
          act on and both look like a flat colour. */}
      <div className="min-h-screen bg-gray-100 p-6 dark:bg-gray-950">
        <div className="mx-auto max-w-3xl space-y-3">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="rounded-xl border border-gray-200/60 bg-white p-5 dark:border-white/[0.06] dark:bg-gray-900"
            >
              <div className="h-3 w-1/3 rounded bg-gray-200 dark:bg-gray-800" />
              <div className="mt-3 h-3 w-full rounded bg-gray-200 dark:bg-gray-800" />
              <div className="mt-2 h-3 w-4/5 rounded bg-gray-200 dark:bg-gray-800" />
            </div>
          ))}
        </div>
      </div>
      <FriendsPanel
        friends={c.friends}
        pendingReceived={c.pendingReceived}
        isLoading={c.isLoading ?? false}
        error={c.error ?? null}
        onClose={noop}
        onSelect={noop}
        onAccept={noop}
        onDecline={noop}
        onOpenDirectory={c.onOpenDirectory}
      />
    </>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>
)
