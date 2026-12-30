/**
 * THROWAWAY visual harness for the two surfaces that had no dark mode at all —
 * `ModeratorQueue` and `InformUpgradePrompt`. Not part of the app.
 *
 * 🔴 WHY A HARNESS. Neither can be reached by clicking on a fresh clone, and for
 * different reasons. The queue is mounted by AppShell behind `useIsModerator`,
 * which reads `civic_spaces.moderators` — so it needs `.env.local`, a real
 * session, AND a row naming that account; the dev-guest id has none of the
 * three. The upgrade prompt opens when an Inform-tier account tries to compose,
 * and tier comes from `connected_profiles`, which dev-guest also has no row in.
 * The design rule is that a change is judged on light AND dark across desktop
 * AND mobile; with no harness that judgement could only ever be made in
 * production, against live flagged content, by a moderator.
 *
 * The queue takes no data props — it calls `useModQueue` itself — so this page
 * seeds React Query's cache with `src/mocks/modQueue.ts` instead of faking the
 * hook. That keeps the component under test unmodified: the same query key, the
 * same loading and empty branches, the same markup the app renders.
 *
 * 🔴 ONE CASE PER PAGE, chosen with `?case=<key>` — both of these are `fixed
 * inset-0` overlays measured against the viewport, so putting two on a page
 * stacks them and shoots whichever won the z-order.
 *
 * Served at /mod-harness.html in dev only; `vite build` never sees it.
 */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import '../index.css'
import ModeratorQueue from '../components/ModeratorQueue'
import InformUpgradePrompt from '../components/InformUpgradePrompt'
import { MOCK_MOD_QUEUE } from '../mocks/modQueue'
import type { ModQueueItem } from '../types/database'

const noop = () => {}

/**
 * The key `useModQueue` builds for its first render: the filter starts at '',
 * which the hook turns into `category: undefined`. Written out rather than
 * imported because the hook does not export it — if the hook's key changes, this
 * page shows the loading state forever, which is a visible failure rather than a
 * silently wrong shot.
 */
const QUEUE_KEY = ['mod-queue', { status: 'pending', category: undefined }]

function queueClient(items: ModQueueItem[]) {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false, refetchOnMount: false },
    },
  })
  qc.setQueryData(QUEUE_KEY, items)
  return qc
}

type Case = { key: string; label: string; render: () => React.ReactNode }

const CASES: Case[] = [
  {
    key: 'queue',
    label: 'Moderation queue — three flagged items, first is HIGH',
    render: () => (
      <QueryClientProvider client={queueClient(MOCK_MOD_QUEUE)}>
        <ModeratorQueue onClose={noop} />
      </QueryClientProvider>
    ),
  },
  {
    key: 'queue-empty',
    label: 'Moderation queue — nothing to review',
    render: () => (
      <QueryClientProvider client={queueClient([])}>
        <ModeratorQueue onClose={noop} />
      </QueryClientProvider>
    ),
  },
  {
    key: 'upgrade',
    label: 'Inform-tier upgrade prompt',
    render: () => <InformUpgradePrompt isOpen onClose={noop} />,
  },
]

function Harness() {
  const key = new URLSearchParams(window.location.search).get('case') ?? 'queue'
  const chosen = CASES.find((c) => c.key === key)

  if (!chosen) {
    return (
      <div className="p-8 font-sans text-sm text-gray-900 dark:text-gray-100">
        <p className="font-semibold">No case named “{key}”.</p>
        <ul className="mt-3 space-y-1">
          {CASES.map((c) => (
            <li key={c.key}>
              <a className="text-brand underline dark:text-brand-light" href={`?case=${c.key}`}>
                {c.key}
              </a>{' '}
              — {c.label}
            </li>
          ))}
        </ul>
      </div>
    )
  }

  // The page behind the overlay, so a transparent panel shows as one.
  return <div className="min-h-screen bg-gray-50 dark:bg-gray-950">{chosen.render()}</div>
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
)
