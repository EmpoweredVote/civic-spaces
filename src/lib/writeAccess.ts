/**
 * May this viewer write here, and if not, why not — as pure functions over plain
 * data, in one place, failing closed.
 *
 * 🔴 This module has no runtime imports, deliberately. Every import below is
 * `import type`, which is erased, so `node --experimental-strip-types` can load
 * this file and run the SHIPPED functions rather than a transcription of them.
 * `scripts/check-write-access.mjs` does exactly that. A copy-test passes while
 * the shipped code is wrong, so do not add a value import here without moving
 * the check to something that can still reach the real thing. That is also why
 * ViewedSlice.sliceType is a bare `string` rather than the SliceType union — a
 * type-only import of it would be fine, but nothing here needs to narrow, and a
 * plain string keeps the module's dependency list at zero.
 *
 * Nothing here touches React, React Query, Supabase, `localStorage` or the
 * network. The caller owns all of that and passes the answers in.
 *
 * It replaces this, at AppShell.tsx:840:
 *
 *     const activeIsViewOnly =
 *       !!activeSlice && !!activeViewing && activeViewing.id !== activeSlice.id
 *
 * which FAILS OPEN: with no activeSlice the whole expression is `false` — "not
 * gated" — so the composer, the FAB and the reply box are offered to someone RLS
 * can only refuse. It was written when the only non-writable state was a sibling
 * of a slice you hold, where absence of a slice meant "no tab", not "a tab you
 * cannot write in". Phase 17 adds a third state — another place entirely — and
 * absence of a slice becomes the common case there.
 */

// ── Types ────────────────────────────────────────────────────────────────────

/** A slice as it appears ON SCREEN. `id` is null for a place with no slice row. */
export interface ViewedSlice {
  /**
   * The `slices.id` when a row exists for this place and level, else null.
   *
   * 🔴 Null is the honest value and it is the COMMON one. Slice rows are created
   * on demand by POST /api/civic-spaces/assign, which only ever runs for a
   * signed-in Connected member, so a (city, <geoid>) row exists only where a
   * member already lives — 15 rows in the entire product (research Q3.3). Most
   * places a visitor names have no row at all. A type that insisted on a string
   * would force a synthetic id somewhere, and a synthetic id in an ownedSliceIds
   * lookup is a coin toss; null fails closed for free.
   */
  id: string | null
  sliceType: string
  /** null only for a placeless type whose geoid the shell does not carry. */
  geoid: string | null
}

export type NoWriteReason = 'signed-out' | 'no-slice' | 'other-place' | 'sibling-shard'

export interface WriteContext {
  /** The slice on screen, or null when nothing is. */
  viewed: ViewedSlice | null
  /** Every slices.id the viewer is a member of. Empty for a guest AND for an Inform account. */
  ownedSliceIds: ReadonlySet<string>
  /** placeKey() for every slice the viewer holds. Lets a sibling shard be told from another place. */
  ownedPlaceKeys: ReadonlySet<string>
  /** False for a visitor with no session at all. */
  isAuthenticated: boolean
}

// ── Keys ─────────────────────────────────────────────────────────────────────

/**
 * `(slice_type, geoid)` — the key a jurisdiction's shards all share, and the key
 * `posts_select_sibling_slice` joins on (20260917000000_sibling_slice_read_access.sql).
 *
 * 🔴 NOT compositionKey() from exploreComposition.ts, which looks almost identical
 * and must not be reused here. That one collapses federal / unified / volunteer to
 * the slice type ALONE, which is correct for choosing Explore content and wrong for
 * this: a place comparison is the last thing that should inherit a deliberate
 * normalisation that erases geoids. Two keys, two jobs, no shared function.
 */
export function placeKey(sliceType: string, geoid: string | null): string {
  return `${sliceType}|${geoid ?? ''}`
}

/**
 * The slice types anyone may READ without an account — Phase 18's public read path.
 *
 * 🔴 D-28: this is an ALLOWLIST, never a denylist. New private space types are
 * landing in `slices.slice_type`, and a denylist ("everything except volunteer")
 * would publish each one silently, on the day it is created, with nobody touching
 * this file. Under an allowlist the new type stays private until someone adds it
 * here ON PURPOSE. Volunteer, and whatever private types take that slot, are
 * deliberately absent.
 *
 * 🔴 The SQL repeats this list as a literal array —
 * supabase/migrations/20261030000100_public_read.sql — and the two must change
 * together. Neither side can import the other; check-write-access.mjs pins this one.
 */
export const PUBLIC_SLICE_TYPES: readonly string[] = ['city', 'county', 'state', 'federal', 'unified']

/** Is this slice type readable by a visitor with no account? Unknown types are not. */
export function isPublicSliceType(t: string): boolean {
  return PUBLIC_SLICE_TYPES.includes(t)
}

/**
 * The slice types that DIVIDE when they fill (design §4.2).
 *
 * Volunteer is absent for a structural reason rather than a product one: it is
 * not a place. It is role-gated through `assignVolunteerIfEligible`, membership
 * is revocable when the role goes away, and its population is bounded by who
 * holds the role. There is no small town there to protect.
 *
 * 🔴 THIS DELIBERATELY REPEATS THE FIVE STRINGS ABOVE RATHER THAN ALIASING
 * `PUBLIC_SLICE_TYPES`, and `check-write-access` assertion 63 fails if anyone
 * "tidies" it into an alias. The two lists are equal today by coincidence, not
 * by rule: one is a CAPACITY decision, the other a DISCLOSURE allowlist (D-28).
 * Share the object and a future private slice type cannot be split without
 * being published to the whole internet, nor published without being split.
 *
 * 🔴 The SQL repeats it too — supabase/migrations/20261102000100 — and the two
 * must change together. Neither side can import the other; the guard pins this.
 */
export const SPLITTABLE_SLICE_TYPES: readonly string[] = ['city', 'county', 'state', 'federal', 'unified']

/** Does this slice type divide at the cap? Unknown types do not. */
export function isSplittableSliceType(t: string): boolean {
  return SPLITTABLE_SLICE_TYPES.includes(t)
}

/**
 * Is the viewer's own row at this level the SAME JURISDICTION as the one a
 * visited place presents there?
 *
 * 🔴 This is the test that decides whether a visited place shows the viewer's
 * REAL row or a `place:` sentinel, and getting it wrong is what made a member
 * looking at their own county read "You're exploring Slice — read-only".
 *
 * Both halves are compared. `sliceType` alone is not enough — every member holds
 * SOME county — and `geoid` alone is not either, because geoids are only unique
 * within a level.
 *
 * 🔴 It is deliberately NOT `placeKey`-based, even though that looks equivalent.
 * `ownedPlaceKeys` answers "does the viewer hold this jurisdiction at all",
 * which is the SIBLING-SHARD question and is true for a different shard of the
 * same place. This asks something narrower: is THIS row the one to render. The
 * two differ precisely where the bug lived, so they stay separate functions.
 *
 * 🔴 Placeless levels are real matches, not special cases. In production a
 * member's federal row is `('federal', 'US')` and every visited place's federal
 * level is `('federal', 'US')` too — so the national space is the viewer's own
 * on every visit, which is true: there is one of it. `devMockData.ts` gives the
 * dev id `federal.geoid = '3711'` ON PURPOSE, to keep `compositionKey`'s
 * normalisation honest, so this match is the one case the browser checks CANNOT
 * reach. That is why it is a pure function with its own assertions.
 */
export function isSameJurisdiction(
  own: { sliceType: string; geoid: string } | null | undefined,
  sliceType: string,
  geoid: string,
): boolean {
  if (!own) return false
  return own.sliceType === sliceType && own.geoid === geoid
}

/** Does the viewer hold any slice of this LEVEL, anywhere? */
function holdsLevel(ownedPlaceKeys: ReadonlySet<string>, sliceType: string): boolean {
  const prefix = `${sliceType}|`
  for (const key of ownedPlaceKeys) {
    if (key.startsWith(prefix)) return true
  }
  return false
}

// ── The primitive ────────────────────────────────────────────────────────────

/**
 * Why this viewer may NOT write in the slice on screen — or null, meaning they may.
 *
 * One body, four reasons, ordered so the reason is useful and not merely correct:
 * 'signed-out' first because it is the only one whose remedy is "sign in".
 *
 * 🔴 FAILS CLOSED, and the ordering is how. Absence of a slice reaches a `return`
 * with a reason in it BEFORE any membership test runs, so the fail-open shape of
 * the expression this replaces cannot come back by accident. Move the no-slice
 * branch below the membership test and check-write-access.mjs goes red on 4, 5
 * and 9 — the fail-open shape itself.
 *
 * 🔴 There is no `tier` term and there must never be one. D-04 says an Inform
 * account receives exactly what an anonymous visitor receives. An Inform account
 * holds no slice_members rows, so its ownedSliceIds and ownedPlaceKeys are both
 * empty and it lands in the no-slice / other-place branch BY CONSTRUCTION — D-04
 * is satisfied by the data rather than by a rule someone has to remember to write,
 * and therefore by a rule nobody can later delete. Adding `if (tier === 'inform')`
 * here turns nothing in the check green or red, which is the demonstration.
 *
 * 🔴 This body is D-21's seam. An Empowered account's cross-slice reach — their
 * posts reveal their identity and can reach many slices at once — belongs HERE and
 * nowhere else: one body changes and every consumer inherits it. Write it inline at
 * a call site as `|| isEmpowered` and the next person has to find every call site
 * again, and no check can reach the rule.
 */
export function whyNoWrite(ctx: WriteContext): NoWriteReason | null {
  // 1. No session at all — including an Inform account's, which holds no slices
  //    and so would fail below anyway. First because the remedy differs.
  if (!ctx.isAuthenticated) return 'signed-out'

  const viewed = ctx.viewed

  // 2. Nothing on screen, or a place with no slice row to be a member of. Which
  //    reason depends on whether the viewer holds this LEVEL elsewhere: if they
  //    do, this is somebody else's city; if they do not — the unincorporated
  //    member with no city at all — there is simply no slice here.
  //    A null `viewed` has no level to ask about, so it takes the stricter answer.
  if (!viewed) return 'other-place'
  if (!viewed.id) {
    return holdsLevel(ctx.ownedPlaceKeys, viewed.sliceType) ? 'other-place' : 'no-slice'
  }

  // 3. Their own shard.
  if (ctx.ownedSliceIds.has(viewed.id)) return null

  // 4. Same jurisdiction, different shard — readable since Phase 16, never writable.
  if (ctx.ownedPlaceKeys.has(placeKey(viewed.sliceType, viewed.geoid))) return 'sibling-shard'

  // 5. A different place entirely.
  return 'other-place'
}

// ── Derived ──────────────────────────────────────────────────────────────────

/**
 * May this viewer write in the slice on screen?
 *
 * Derived from whyNoWrite, never parallel to it. Two functions that each decide
 * the same thing is the shape the current_user_id() incident already punished
 * this codebase for: when the two disagree the failure looks like missing data,
 * not like a bug in either.
 */
export function canWriteIn(ctx: WriteContext): boolean {
  return whyNoWrite(ctx) === null
}

/** What the surface does: whether to gate it, and what to say if it is gated. */
export interface WriteGate {
  /** Hide the composer, the FAB and the reply box, and render the closed door. */
  isViewOnly: boolean
  /** The door's wording. Null means "gated, and nothing may be claimed about why". */
  reason: NoWriteReason | null
}

/**
 * The gate the shell actually renders: `whyNoWrite`'s answer, plus the one thing it
 * cannot know — that the DATABASE has already refused a write on this page.
 *
 * 🔴 It is a second input, never a fifth reason. `writeRefused` is set by `42501`,
 * which separates nothing: a suspended account and a membership that moved under an
 * open page produce the identical error (`isWriteRefusal` in writeErrors.ts says why
 * at length). So a refusal can shut the door and must not be allowed to label it —
 * `reason` passes through untouched, and when `whyNoWrite` had nothing to say it
 * stays null. Null is already a state `ReplyClosedNotice` renders: the sentence-less
 * shell, "Replying is not available here.", no control. That is the whole behaviour,
 * and it is the decision Chris took on 2026-12-13: the generic read-only notice, not
 * a distinct "your account is suspended" state. Adding `'refused'` to NoWriteReason
 * would force a sentence into `replyClosedCopy` that is a guess in at least one of
 * the two cases, and it would put the cause in the DOM beside it.
 *
 * 🔴 The refusal only ever ADDS gating. It cannot clear a reason `whyNoWrite` gave,
 * and a specific reason survives a refusal: a member refused while reading a sibling
 * shard still gets the sibling-shard sentence, which is both true and more useful
 * than the generic one.
 *
 * 🔴 It is here rather than written out as `|| writeRefused` at the three call sites
 * in AppShell for the reason this module's header gives about every other rule in
 * it: an expression at a call site is a rule no check can reach, and the three call
 * sites are exactly where the feed, the per-tab panels and Volunteer would drift
 * apart. Volunteer is the one that proves it — it passes no `isViewOnly` at all
 * today, because a member is always a member of their own volunteer slice, and it
 * is therefore the surface a refusal would otherwise never reach.
 *
 * ── `isSuspended`, the THIRD input (2026-12-13) ──────────────────────────────
 *
 * 🔴 It arrives here rather than staying where it was, and the move IS the fix.
 * `profile.is_suspended` used to be read at three call sites that each did
 * something different with it: `handleCompose` raised a toast naming suspension,
 * the FAB beside it rendered `disabled`, and `ThreadView` silently dropped "Write
 * a reply" with no notice at all. So one member met a DISTINCT suspended state
 * when the mirror had been written and the GENERIC notice when it had not — and
 * Chris's 2026-12-13 decision says the generic notice is the one that survives.
 * Three treatments of one state is not a copy problem with three instances; it is
 * one missing input to this function.
 *
 * 🔴 It is a THIRD INPUT rather than a fifth reason, for exactly the reason
 * `writeRefused` is: `reason` passes through untouched and stays null when
 * `whyNoWrite` had nothing to say, so the door shuts and nothing in the DOM or on
 * screen names suspension. That is not squeamishness — `mod_action` already
 * raises one `'forbidden'` for both the roster check and the standing check, so
 * naming it here would be a claim this app cannot support.
 *
 * 🔴 WHY THE MIRROR IS TRUSTWORTHY IN THIS DIRECTION, which is not obvious given
 * how loudly everything else here says it is not. ev-accounts reply 12 §1
 * (measured, and pinned by a test of theirs that asserts the sequence
 * `['connect', 'mirror']`) establishes that `connect.connected_profiles` — which
 * IS the suspension — is written FIRST, and our copy after, inside a try/catch
 * that never rethrows. So `is_suspended === true` implies `connect` already says
 * suspended: no false positives, and gating on it cannot lock out an active
 * member. What it has is false NEGATIVES, every one of which is the case
 * `writeRefused` exists to catch. The two inputs are complementary, which is why
 * both are here and neither replaces the other.
 *
 * 🔴 And unlike the refusal latch, this one is LIVE and may reopen. Nothing clears
 * `writeRefused` but a reload (see writeRefusal.ts), because the mirror's
 * unreliability is the whole reason it exists. This term is a plain read of the
 * current mirror, so an unsuspension that reaches it reopens the door — sound for
 * the same ordering reason, in reverse.
 */
export function writeGate(
  reason: NoWriteReason | null,
  writeRefused: boolean,
  isSuspended = false,
): WriteGate {
  return { isViewOnly: reason !== null || writeRefused || isSuspended, reason }
}

// ── The closed door's copy ───────────────────────────────────────────────────

/** The two places a closed door is rendered. The feed composes posts; a thread replies. */
export type ReplyClosedSurface = 'feed' | 'thread'

/**
 * The sentence for a door that is shut and cannot say why — `writeGate` returning
 * `isViewOnly` with a null `reason`.
 *
 * 🔴 IT NAMES THE ACTION THE VIEWER WAS ABOUT TO TAKE, AND THAT IS THE WHOLE
 * CONTENT OF THIS FUNCTION. On the feed that action is posting; in a thread it is
 * replying. The string was `'Replying is not available here.'` on both, written
 * inline in `ReplyClosedNotice` when the thread was the only surface that could
 * reach it — so the feed told a member that replying was unavailable at the moment
 * they tried to POST. Harmless while the null branch was nearly unreachable; the
 * 42501 latch (2026-12-13) made it the sentence a refused member is most likely to
 * see, on the surface it is wrong for.
 *
 * 🔴 IT LIVES HERE AND NOT IN THE COMPONENT, for the reason every other rule in
 * this module does: `check-write-access.mjs` runs the shipped copy of this file,
 * and a string inlined in JSX is a rule no check can reach. That is not
 * hypothetical here — being inline is precisely how this one went wrong unnoticed.
 *
 * 🔴 The three NAMED reasons that name an action are surface-aware too, as of
 * 2026-12-14 — see `replyClosedCopy`. They were left behind when this function was
 * split out, on the correct ground that rewriting a decision's text is a decision
 * and not a bug fix; Chris took that decision. The shape is this function's, which
 * is what the earlier note asked for: one seam in this module, never a conditional
 * per call site.
 */
export function replyClosedFallbackSentence(surface: ReplyClosedSurface): string {
  return surface === 'feed'
    ? 'Posting is not available here.'
    : 'Replying is not available here.'
}

/**
 * Pick the half of a two-surface sentence this surface speaks.
 *
 * 🔴 BOTH HALVES ARE WRITTEN OUT, and that is the whole reason this takes two
 * strings instead of substituting a verb. A `.replace(/[Rr]eplying/, …)` over
 * Chris's words would be the same move `check:place-resolve` 46 and 47 exist to
 * catch on the county join: a "helpful" normalisation that is right until the one
 * case it is not, with nothing in the diff to read. These are copy decisions, so
 * they are spelled, reviewed and pinned verbatim — `check:write-access` 49a/49b for
 * the sentences, 50 for the one LABEL that names an action.
 *
 * 🔴 It is a helper, not a fifth field. A caller never sees it: `replyClosedCopy`
 * resolves the surface and hands back the same flat `ReplyClosedCopy` it always
 * did, so no component learns a second shape of this rule.
 */
function perSurface(surface: ReplyClosedSurface, feed: string, thread: string): string {
  return surface === 'feed' ? feed : thread
}

/** Where the control behind a closed door goes, or null when there is nowhere useful. */
export type ReplyClosedAction = 'explainer' | 'accounts-app' | null

export interface ReplyClosedCopy {
  /** What is true about why they cannot write here. Names the rule, never the remedy. */
  sentence: string
  action: ReplyClosedAction
  /** Null exactly when `action` is null; a nameless button is a dead end. */
  actionLabel: string | null
}

/**
 * Why the reply box is not here, in words, for each reason `whyNoWrite` can give.
 *
 * 🔴 It lives in this module and not in the component, for the same reason the seam
 * comment on `whyNoWrite` gives: a rule kept at a call site is a rule no check can
 * reach, and `check-write-access.mjs` runs this file for real.
 *
 * 🔴 D-36 — THE SENTENCE NAMES THE RULE, NOT THE REMEDY. Chris: *"say 'Replying is
 * open to Connected accounts'"*. It does not say "Sign in", and the control does not
 * open a login form: D-37 puts the explainer AFTER the attempt, reached by pressing
 * the door rather than pushed in front of it. The copy that said "Sign in" is the
 * thing this replaces.
 *
 * 🔴 D-36 NOW HAS TWO HALVES, one per surface (2026-12-14, Chris's call). The rule it
 * names is unchanged; only the ACTION it names changes, because the feed composes
 * posts and a thread composes replies. The thread half is his 2026-11 wording
 * untouched; the feed half is its counterpart. Both are pinned verbatim by
 * `check:write-access` 49a/49b — two pins, because one pin on one surface is how the
 * other surface drifts unseen. 🔴 The pin was previously cited as assertion **51** in
 * this file, in CLAUDE.md and in #220; 51 is D-04. The correct citation has always
 * been **49**.
 *
 * 🔴 AND SO DOES ITS LABEL, one pass later the same day: "Connect an account to post"
 * on the feed, "Connect an account to reply" in a thread. It is the only label that
 * names an action — "How civic spaces work" and "Check the address on your account"
 * name none and stay single, held there by 50b the way 49d holds `'no-slice'`. Leaving
 * it behind had the feed contradicting itself in two lines: a button offering to reply
 * directly beneath a sentence about posting.
 *
 * 🔴 WHY THIS WAS WORTH RE-OPENING A DECISION FOR, since the bar is high and should
 * be: `replyClosedFallbackSentence` was made surface-aware first, and it covers the
 * NEAR-UNREACHABLE branch — a live 42501, or an `is_suspended` that is false for every
 * row in production. These three cover the most-reached one. `'signed-out'` on a
 * public city feed is what EVERY anonymous visitor meets, on every public slice, since
 * the public read path opened 2026-11-02. The repair had landed on the rare path and
 * left the common one saying "Replying" under a control labelled Post. (Reachability,
 * not measured traffic — this repo has no analytics and the claim is not that it does.)
 *
 * 🔴 `'no-slice'` is NOT surface-aware and must not become so. It names no action at
 * all — "There is no civic space at this level for your address yet." is true word for
 * word on both surfaces, and splitting it would be two strings to keep in step for no
 * reader-visible gain. Assertion 49d holds it identical on purpose, so that a later
 * pass "finishing the job" goes red rather than quietly doubling it.
 *
 * 🔴 Exhaustive over `NoWriteReason` with NO `default` branch, deliberately. Add a
 * fifth reason and this stops compiling, which is the point — a `default` here would
 * hand a new reason the signed-out copy, and the signed-out copy is a statement about
 * accounts that would be false for whatever the new reason turns out to be.
 *
 * 🔴 The per-reason split is the whole value. Telling someone who already holds a
 * Connected account that "replying is open to Connected accounts" is a non-answer,
 * and offering the tier explainer to the unincorporated member — who has the account
 * and simply has no space at this level — is actively wrong. Three different causes,
 * three different true sentences, and only two of them have a remedy at all.
 */
/**
 * Whether to offer "Back to my spaces".
 *
 * 🔴 THE REASON ALONE CANNOT ANSWER THIS, and assuming it could is how a D-04
 * violation shipped. `whyNoWrite` puts an Inform account in `'other-place'` BY
 * CONSTRUCTION — it holds no `slice_members` rows, so both its sets are empty —
 * and that is the same branch a Connected member visiting another city lands in.
 * Gating the control on `reason` therefore excluded the signed-out visitor, which
 * was the intent, and NOT the Inform account, which D-04 says receives exactly
 * what an anonymous visitor receives. The one visitor the rule was written for
 * was the one visitor it missed: offered a control named after spaces it has not
 * got, which on click ran `leavePlace` and dropped it on the welcome screen.
 *
 * Membership answers it and tier does not, which is the distinction this module
 * insists on everywhere else. `hasOwnSpaces` is `ownedSliceIds.size > 0` — data.
 *
 * 🔴 It lives HERE, not in a component, because there are two notices —
 * `ReplyClosedNotice` and `ReadOnlyNotice` — and before this they disagreed:
 * one gated on the reason, the other on nothing but the callback's presence. Two
 * shapes of the same rule is what let them drift apart in the first place, and a
 * rule in this module is a rule `check:write-access` runs the shipped copy of.
 */
export function offersReturnToOwnSpaces(
  reason: NoWriteReason | null,
  hasOwnSpaces: boolean,
): boolean {
  if (!hasOwnSpaces) return false
  return reason === 'other-place' || reason === 'sibling-shard'
}

export function replyClosedCopy(
  reason: NoWriteReason,
  surface: ReplyClosedSurface,
): ReplyClosedCopy {
  switch (reason) {
    case 'signed-out':
      // 🔴 Only a viewer with NO SESSION reaches this. An Inform account does NOT —
      // it is authenticated, holds no slices, and lands in 'other-place' below. See
      // whyNoWrite's own note ("First because the remedy differs") and
      // check-write-access 51b, which exists to keep that true.
      return {
        // 🔴 The thread half is D-36 verbatim. See the note above on why there are two.
        sentence: perSurface(
          surface,
          'Posting is open to Connected accounts.',
          'Replying is open to Connected accounts.',
        ),
        action: 'explainer',
        // 🔴 THE LABEL IS SPLIT TOO, 2026-12-14 — Chris's call, one step behind the
        // sentences and the same day. It was held back from that pass on the argument
        // that it names the ACCOUNT the viewer would connect rather than the keystroke
        // they were about to make — true of "Connect an account", and not of the three
        // words after it. "to reply" is the keystroke, and on the feed it was the wrong
        // one: a button reading "Connect an account to reply" sat directly beneath
        // "Posting is open to Connected accounts.", so the surface contradicted itself
        // in two lines once the sentence moved and the label did not.
        //
        // 🔴 What assertion 50 is really about survives the split untouched: neither
        // half may say "sign in", which is surface-invariant and is still checked on
        // both. The exact strings are pinned per surface by 50; 50b holds them apart
        // and holds the OTHER two labels together; 50c is the leak check, the label's
        // half of 49e.
        actionLabel: perSurface(
          surface,
          'Connect an account to post',
          'Connect an account to reply',
        ),
      }

    case 'other-place':
      /**
       * 🔴 EVERY VIEWER WHO REACHES THIS IS ALREADY SIGNED IN, because 'signed-out'
       * is returned first for `!isAuthenticated`. So neither the sentence nor the
       * label may tell them to get an account — that is a non-answer to a Connected
       * member visiting another city, and the first draft put it in the LABEL
       * ("Connect an account to reply") after assertion 52 had removed it from the
       * sentence. Both halves now avoid it.
       *
       * 🔴 And the sentence must be true for TWO different populations, because
       * whyNoWrite cannot tell them apart and must not grow a tier term to try:
       *   - a Connected member of somewhere else, who does not live here;
       *   - an Inform account ANYWHERE, including in the city it lives in.
       * "belongs to the people who live under this government" was the first draft
       * and is false for the second: an Inform account in its own city does live
       * there, and still cannot reply. Membership of the space is the one rule true
       * of both, and it is the rule the code actually applies.
       */
      return {
        // 🔴 BOTH halves must stay true for BOTH populations named above — a Connected
        // member of somewhere else, and an Inform account in the city it does live in.
        // "members of this civic space" is the rule the code actually applies, and it
        // survives the verb change untouched: only the action moved.
        sentence: perSurface(
          surface,
          'Posting here is for members of this civic space.',
          'Replying here is for members of this civic space.',
        ),
        action: 'explainer',
        actionLabel: 'How civic spaces work',
      }

    case 'sibling-shard':
      // The same jurisdiction, a different room. Neither the explainer nor the
      // accounts app helps: they already have everything they need. Offering a
      // remedy would be a lie about the cause, so there is no action at all.
      return {
        // 🔴 Only the SECOND sentence moves. The first is a statement about where the
        // viewer is, which no surface changes, and keeping it identical is what makes
        // the two halves diffable at a glance.
        sentence: perSurface(
          surface,
          'This is another slice of the same place. Your posts stay in your own slice.',
          'This is another slice of the same place. Your replies stay in your own slice.',
        ),
        action: null,
        actionLabel: null,
      }

    case 'no-slice':
      // 🔴 The one case where the explainer is WRONG. This viewer is Connected
      // already; their address resolves to no space at this level, which ev-accounts
      // treats as an answer rather than an error, and the only place that can change
      // is the accounts app.
      return {
        sentence: 'There is no civic space at this level for your address yet.',
        action: 'accounts-app',
        actionLabel: 'Check the address on your account',
      }
  }
}

/**
 * May this viewer READ the conversations in the slice on screen?
 *
 * 🔴 NOT the same question as canWriteIn. A sibling shard is readable and not
 * writable — posts_select_sibling_slice joins on (slice_type, geoid), so every
 * shard of a jurisdiction the viewer belongs to is readable today. Key this on
 * viewed.id instead of placeKey and that Phase 16 behaviour regresses silently;
 * check-write-access.mjs assertion 13 is the one that catches it.
 *
 * 🔴 The gate is the SLICE TYPE, not the session and not membership. Phase 18 made
 * the five public types readable by anyone — no account, no slice, no row — while
 * volunteer (and whatever private types follow it) kept the old rule exactly. The
 * two branches below are deliberately not merged into one expression: they answer
 * different questions, and a reader who sees only the second one would conclude
 * this function is still about membership.
 *
 * 🔴 The public branch returns true for a slice with `id === null`, and that is the
 * COMMON case rather than an edge one. Slice rows are created on demand by /assign,
 * which only runs for signed-in members, so most places a visitor names have no row
 * at all. "Readable" here means "this conversation is public", not "there is one".
 *
 * 🔴 The private branch is where the session check still does work, and it must stay
 * ahead of the membership test. A caller can hold the last member's ownedPlaceKeys
 * for a render or two after logout — useAuth flips isAuthenticated from an effect —
 * so membership alone would briefly admit a signed-out viewer to a private space.
 * check-write-access.mjs assertion 41 carries a stale-sets viewer for exactly that.
 *
 * 🔴 What has NOT changed, and 18-04 still depends on it: where this returns false,
 * the UI must SAY so. Rendering an empty feed instead reads as "nobody said anything
 * here", which is a lie told silently — and the phase that made cities public is
 * precisely the one that makes the two sentences distinguishable, because a public
 * place with no posts can now be asked and answered honestly.
 */
export function canReadConversationsIn(ctx: WriteContext): boolean {
  const viewed = ctx.viewed
  if (!viewed) return false

  // Public: the allowlist is the whole gate. No session, no membership, no row.
  if (isPublicSliceType(viewed.sliceType)) return true

  // Private: unchanged since Phase 16. Session first, then the jurisdiction key —
  // placeKey and not viewed.id, so a sibling shard of a private space stays readable.
  if (!ctx.isAuthenticated) return false
  return ctx.ownedPlaceKeys.has(placeKey(viewed.sliceType, viewed.geoid))
}
