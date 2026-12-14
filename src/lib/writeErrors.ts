/**
 * Thrown by the write hooks BEFORE any request, for the reserved local-dev id.
 *
 * 🔴 `dev-guest` reads fixture slices and posts (`mock-federal`, `mock-post-…`) and
 * holds no real session, so an insert can only fail — with `.env.local` set it went
 * to the real database carrying a fixture slice id and failed as "Something went
 * wrong on our side", which reads as a bug in posting. Refusing up front says the
 * true reason and sends nothing. It is never a simulated success: nothing is saved,
 * and the composer says so.
 */
export class TestAccountWriteError extends Error {
  constructor() {
    super('test-account')
    this.name = 'TestAccountWriteError'
  }
}

/**
 * Did the DATABASE refuse this write — Postgres `42501`, insufficient privilege?
 *
 * 🔴 This is the backstop behind every client-side write gate, and since the
 * suspension gate shipped (`20261213000000`, 13 RESTRICTIVE policies) it has a
 * cause the client cannot see coming. A suspended member is refused by RLS on the
 * strength of `connect.connected_profiles.account_standing`, which IS the
 * suspension; our `civic_spaces.connected_profiles` copy — the one `is_suspended`
 * is generated from and the one the composer gates on — is written AFTER it, in a
 * `try/catch` that logs and never rethrows (ev-accounts reply 12 §1, measured).
 * So `is_suspended` can read false for a member every write of whose is refused,
 * and the only signal that reaches us is this code.
 *
 * 🔴 It deliberately does NOT try to say WHY, and must not learn to. Two different
 * states produce the identical error — a suspended account, and a membership that
 * moved under an open page — and `42501` carries nothing that separates them. The
 * two flavours of message text ("new row violates row-level security policy" vs
 * "permission denied for table") separate RLS from a missing grant, not suspension
 * from anything else. Guessing here would put a wrong sentence in front of a member,
 * which is worse than the honest absent one: see `ReplyClosedNotice`'s null branch.
 *
 * 🔴 `status === 401` is excluded on purpose. That is "we do not know who you are",
 * whose remedy is re-authentication — `refreshingFetch` in `src/lib/auth.ts` already
 * refreshes from the cookie and retries once — and NOT "you may not write here".
 * Reading `anon`'s "permission denied for table posts" as a standing problem would
 * latch a surface read-only over an expired token. postgrest-js's error object
 * carries no `status` today; the term is here for the shapes that do.
 */
export function isWriteRefusal(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const e = error as { code?: unknown; status?: unknown }
  if (e.status === 401) return false
  return e.code === '42501'
}

/**
 * False when pressing Post again cannot help, so the composer stops suggesting it.
 *
 * A refused write joins the local test id here: RLS does not flap, so the second
 * attempt is refused exactly like the first. Offering "Try again" would be inviting
 * a member to re-run a request whose answer is already known.
 */
export function canRetryWrite(error: unknown): boolean {
  return !(error instanceof TestAccountWriteError) && !isWriteRefusal(error)
}

/**
 * What to tell a member when a post, reply or edit was NOT saved. One sentence on why,
 * as far as it is known; the caller adds that their text is kept and how to retry.
 *
 * Shapes seen: a fetch that never reached the server (TypeError "Failed to fetch"), a
 * PostgREST error object with a `code`, and our own Error messages from the hooks.
 */
export function writeErrorMessage(error: unknown): string {
  const e = error as { code?: string; message?: string; status?: number } | null
  const message = e?.message ?? ''
  if (error instanceof TestAccountWriteError) {
    return 'You’re using the local test account, which can’t save posts or replies — nothing was sent. Sign in with a real Empowered account to post.'
  }
  if (error instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(message)) {
    return 'We couldn’t reach Civic Spaces — check your connection.'
  }
  /**
   * 🔴 This used to end "Try signing in again", which was written when the only way
   * to reach 42501 was a session that had changed under the page. The suspension gate
   * added a second way, and for that member signing in again changes nothing — it is
   * false advice given confidently, and it also guesses at a cause this error cannot
   * name. What is true in every case: the database refused it, and nothing was saved.
   *
   * 🔴 It does not say "suspended" either. D-?/Chris, 2026-12-13: the generic
   * read-only notice, not a distinct suspended state — the same restraint
   * `mod_action` already shows by raising one 'forbidden' for both the roster check
   * and the standing check rather than disclosing which failed.
   */
  if (isWriteRefusal(error)) {
    return 'Civic Spaces didn’t accept that — nothing was saved.'
  }
  if (e?.status === 401 || e?.status === 403) {
    return 'You don’t have permission to post here right now. Try signing in again.'
  }
  if (/edit window/i.test(message)) return message
  return 'Something went wrong on our side.'
}
