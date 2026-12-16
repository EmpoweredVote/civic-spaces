/**
 * THROWAWAY visual harness for the two nav-rail panels — not part of the app.
 *
 * Both only render for a signed-in member (AppShell gates them on
 * `isAuthenticated`, and the directory additionally on the member's OWN
 * slices), and both read tables that need a real account with real friends,
 * real requests, real slice membership and a real failure. `FriendsPanel` and
 * `DirectoryPanel` are presentational and take their data as props, so this
 * page mounts them on src/mocks/panelMembers.ts and the light/dark x
 * desktop/mobile check runs with no credentials and no member data.
 *
 * 🔴 ONE CASE PER PAGE, chosen with `?case=<key>`, and nothing is scaled. The
 * first draft put every case in a box down one page, which meant `transform`
 * containers for a `fixed` panel and a `max-h-[88vh]` measured against the
 * viewport rather than the box — so every case was clipped top and bottom and
 * the clipping looked like the design. A panel this size has to be shot at the
 * size it actually opens at.
 *
 * Served at /panel-harness.html in dev only; `vite build` never sees it.
 */
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../index.css'
import { useDebounced } from '../hooks/useDebounced'
import { FriendsPanel } from '../components/FriendsList'
import { DirectoryPanel } from '../components/MemberDirectory'
import {
  MOCK_DIRECTORY,
  MOCK_FRIENDS,
  MOCK_REQUESTS,
  MOCK_SEARCH_CAPPED,
} from '../mocks/panelMembers'
import type { FriendProfile } from '../hooks/useFriends'

const noop = () => {}

type Case = {
  key: string
  label: string
  render: () => React.ReactNode
}

function friendsCase(
  over: Partial<{
    friends: FriendProfile[]
    pendingReceived: FriendProfile[]
    isLoading: boolean
    error: Error | null
    onOpenDirectory: () => void
  }>
) {
  return () => (
    <FriendsPanel
      friends={over.friends ?? []}
      pendingReceived={over.pendingReceived ?? []}
      isLoading={over.isLoading ?? false}
      error={over.error ?? null}
      onClose={noop}
      onSelect={noop}
      onAccept={noop}
      onDecline={noop}
      onOpenDirectory={over.onOpenDirectory}
    />
  )
}

/**
 * The directory's search box is stateful in the real panel, so the harness owns
 * the state too — a hardcoded `searchTerm` with a dead `onChange` would shoot a
 * field nobody can type in, which is exactly the class of bug the harness is
 * meant to catch.
 */
function DirectoryCase({
  members,
  isLoading = false,
  error = null,
  initialTerm = '',
  /**
   * The term the mock results are for. Defaults to the live term, so a case
   * shows its results. Set it to something ELSE to shoot the debounce window —
   * the state where React Query is idle and still holding the previous list.
   */
  settledTerm,
  initialCrossSlice = false,
  isSearching = false,
  searchError = null,
  hasNextPage = false,
  sliceLabel = 'City',
}: {
  members: FriendProfile[]
  isLoading?: boolean
  error?: Error | null
  initialTerm?: string
  settledTerm?: string
  initialCrossSlice?: boolean
  isSearching?: boolean
  searchError?: Error | null
  hasNextPage?: boolean
  sliceLabel?: string | null
}) {
  const [term, setTerm] = useState(initialTerm)
  const [crossSlice, setCrossSlice] = useState(initialCrossSlice)
  return (
    <DirectoryPanel
      sliceLabel={sliceLabel}
      members={members}
      isLoading={isLoading}
      error={error}
      searchTerm={term}
      settledTerm={settledTerm ?? term.trim()}
      onSearchTermChange={setTerm}
      crossSlice={crossSlice}
      onCrossSliceChange={setCrossSlice}
      isSearching={isSearching}
      searchError={searchError}
      hasNextPage={hasNextPage}
      isFetchingNextPage={false}
      onLoadMore={noop}
      onClose={noop}
      onSelect={noop}
    />
  )
}

export const CASES: Case[] = [
  // ---- Friends ----
  {
    key: 'friends-requests',
    label: 'Friends — requests waiting + a full list (filter appears above 6)',
    render: friendsCase({ friends: MOCK_FRIENDS, pendingReceived: MOCK_REQUESTS }),
  },
  {
    key: 'friends-only',
    label: 'Friends — no requests, so no coral and no filter (3 friends)',
    render: friendsCase({ friends: MOCK_FRIENDS.slice(0, 3) }),
  },
  {
    key: 'friends-empty',
    label: 'Friends — empty, with the Member Directory action',
    render: friendsCase({ onOpenDirectory: noop }),
  },
  {
    key: 'friends-loading',
    label: 'Friends — skeleton, matching FeedSkeleton',
    render: friendsCase({ isLoading: true }),
  },
  {
    key: 'friends-error',
    label: 'Friends — says so and stops, never an empty list',
    render: friendsCase({ error: new Error('harness: simulated read failure') }),
  },

  // ---- Member Directory ----
  {
    key: 'directory-list',
    label: 'Directory — a slice roster with more pages',
    render: () => <DirectoryCase members={MOCK_DIRECTORY} hasNextPage />,
  },
  {
    key: 'directory-search',
    label: 'Directory — search capped at the hook’s 50',
    render: () => (
      <DirectoryCase members={MOCK_SEARCH_CAPPED} initialTerm="sample" initialCrossSlice />
    ),
  },
  {
    key: 'directory-settling',
    label: 'Directory — mid-debounce: the box has moved on, so the old list is held back',
    render: () => (
      <DirectoryCase members={MOCK_SEARCH_CAPPED} initialTerm="sampl" settledTerm="samp" />
    ),
  },
  {
    key: 'directory-no-results',
    label: 'Directory — a search that matched nobody in this slice',
    render: () => <DirectoryCase members={[]} initialTerm="zzzz" />,
  },
  {
    key: 'directory-empty',
    label: 'Directory — a slice with nobody in it',
    render: () => <DirectoryCase members={[]} />,
  },
  {
    key: 'directory-loading',
    label: 'Directory — skeleton',
    render: () => <DirectoryCase members={[]} isLoading />,
  },
  {
    key: 'directory-error',
    label: 'Directory — failed read',
    render: () => (
      <DirectoryCase members={[]} error={new Error('harness: simulated read failure')} />
    ),
  },
]


/**
 * A live probe for `useDebounced`, the primitive both panels' searches now sit
 * on. The panel cases cannot test it — they mount the PRESENTATIONAL panels,
 * which never call the hook — so without this the debounce would ship measured
 * only by reading it.
 *
 * It records every settled value on `window`, outside React, because this page
 * runs in StrictMode and a mount effect fires twice there. The check asserts on
 * DISTINCT values, which that duplication cannot move.
 */
declare global {
  interface Window {
    __settled?: string[]
    __typed?: number
  }
}

function DebounceProbe() {
  const [text, setText] = useState('')
  const settled = useDebounced(text, 250)

  useEffect(() => {
    window.__settled = [...(window.__settled ?? []), settled]
  }, [settled])

  return (
    <div className="mx-auto max-w-md p-6">
      <p className="mb-4 rounded bg-brand-yellow px-3 py-2 text-sm font-semibold text-gray-900">
        useDebounced probe — scripts/check-debounce.mjs drives this.
      </p>
      <input
        data-probe="input"
        value={text}
        onChange={(e) => {
          window.__typed = (window.__typed ?? 0) + 1
          setText(e.target.value)
        }}
        className="w-full rounded border border-gray-300 px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
      />
      <p className="mt-3 text-sm text-gray-900 dark:text-gray-100">
        settled: <span data-probe="settled">{settled}</span>
      </p>
    </div>
  )
}

function Index() {
  return (
    <div className="mx-auto max-w-2xl p-6">
      <p className="mb-4 rounded bg-brand-yellow px-3 py-2 text-sm font-semibold text-gray-900">
        Panel harness. Mock profiles from src/mocks/panelMembers.ts — no member data.
      </p>
      <ul className="space-y-2">
        {CASES.map((c) => (
          <li key={c.key}>
            <a
              href={`/panel-harness.html?case=${c.key}`}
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
  if (key === 'debounce-probe') return <DebounceProbe />
  const c = CASES.find((x) => x.key === key)
  if (!c) return <Index />

  return (
    <>
      {/* Something behind the backdrop, or the blur and the scrim have nothing
          to act on and both look like a flat colour. */}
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
      {c.render()}
    </>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>
)
