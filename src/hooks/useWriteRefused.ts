import { useSyncExternalStore } from 'react'
import { isWriteRefused, subscribeWriteRefused } from '../lib/writeRefusal'

/**
 * Has the database refused a write on this page? See `src/lib/writeRefusal.ts`.
 *
 * 🔴 Call it in `AppShell` and nowhere else, and pass the answer down — the rule
 * CLAUDE.md states for every shared hook, because all six feed panels are mounted at
 * once and a hook inside `SliceFeedPanel` runs six times. This one is a subscription
 * to a module-level boolean rather than a fetch, so six copies would be cheap rather
 * than wrong; it is hoisted anyway, because the gate it feeds has to be ONE answer
 * for the whole shell and a per-panel read is how two surfaces come to disagree.
 */
export function useWriteRefused(): boolean {
  return useSyncExternalStore(subscribeWriteRefused, isWriteRefused, isWriteRefused)
}
