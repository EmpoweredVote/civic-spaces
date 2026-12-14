// 🔴 The `.ts` is load-bearing, the way agendaTopics.ts and validators.ts carry one:
// scripts/check-write-access.mjs loads this module through
// `node --experimental-strip-types`, which is Node's ESM resolver and will not
// extension-guess. Drop it and the guard dies at import with ERR_MODULE_NOT_FOUND —
// not a red assertion, a crash — while Vite goes on resolving it happily.
import { isWriteRefusal } from './writeErrors.ts'

/**
 * Has the database refused one of this viewer's writes on this page?
 *
 * ── Why a latch, and why one for the whole page ──────────────────────────────
 *
 * The client gates writing on `profile.is_suspended`, read from our
 * `civic_spaces.connected_profiles` mirror. 🔴 That mirror is not the suspension —
 * `connect.connected_profiles.account_standing` is, and ours is written after it,
 * inside a `try/catch` that logs and never rethrows (ev-accounts reply 12 §1,
 * measured). React Query caches the profile on top of that. So a suspended member
 * can hold a page whose every control says they may write, and whose every write
 * the database refuses — which is exactly the case ev-accounts' decline of the
 * suspend-side re-run rests on: that member is *"stopped and merely seeing a worse
 * message"*. That message is ours. This module is what makes it exist.
 *
 * 🔴 The refusal is remembered rather than merely reported. A composer that shows an
 * error and stays open invites the member to press Post again, and RLS does not
 * flap: the second attempt is refused exactly like the first. Once the database has
 * said no, the honest surface is the read-only one.
 *
 * 🔴 It is page-wide and not per-slice, and that is a deliberate choice between two
 * imperfect scopes. `42501` says nothing about which rows it covers. The one cause
 * we know can produce it today — suspension — covers every slice the member holds,
 * so a per-slice latch would hand the same member a raw error again in the next tab,
 * which is the thing being fixed. The cost is that a slice-scoped cause (a membership
 * that moved) over-gates the member's other slices until they reload. Fail closed:
 * a surface wrongly read-only tells no lies, while a composer the database can only
 * refuse does.
 *
 * 🔴 Nothing clears it. Not a later `is_suspended: false`, above all — the mirror's
 * unreliability is the whole reason this exists, so it must not be allowed to
 * un-gate what the database gated. A reload clears it, which is the right ceremony
 * for "the page's picture of your standing is stale".
 *
 * ── What it is NOT ───────────────────────────────────────────────────────────
 *
 * It is not a claim that the viewer is suspended, and nothing downstream may render
 * it as one. The surface it gates shows `ReplyClosedNotice`'s null-reason branch —
 * "Replying is not available here." — because a refusal is a surface that is gated
 * and cannot name why. See `isWriteRefusal` for why it cannot.
 */
let refused = false

const listeners = new Set<() => void>()

/**
 * Record a failed write. Returns true if it was a refusal and the latch is now set.
 *
 * Call it from the mutation hook, where the error object still exists, rather than
 * from a component: there are four write hooks and two composers, and a rule written
 * at the composer would miss the delete path entirely.
 */
export function noteWriteError(error: unknown): boolean {
  if (!isWriteRefusal(error)) return false
  if (!refused) {
    refused = true
    for (const listener of listeners) listener()
  }
  return true
}

/** Has a write been refused on this page? The store's snapshot. */
export function isWriteRefused(): boolean {
  return refused
}

export function subscribeWriteRefused(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Drop the latch.
 *
 * 🔴 Deliberately wired to NO control in the product — there is no "try anyway"
 * button and there must not be one, because the database's answer does not change
 * because a member pressed something. It exists so a check can run the shipped
 * module more than once in a process.
 */
export function resetWriteRefused(): void {
  if (!refused) return
  refused = false
  for (const listener of listeners) listener()
}
