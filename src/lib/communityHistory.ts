/**
 * One row of a community's History, as a sentence — Phase 20-02, plan 3 task 4.
 *
 * Design: docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md §8.4, §8.5
 *
 * 🔴 THE MEMBER-FACING HISTORY IS THE ONE SURFACE THAT UNNAMES, AND THE NAME IS
 * ALREADY GONE BY THE TIME IT GETS HERE. `community_history` returns
 * `subjectName` as NULL to a viewer who may not have it; this module renders what
 * it was given. A client that received the name and declined to paint it would
 * have leaked it to anyone with a network tab, which is why the decision is
 * server-side and this is only its second half. `check:write-access` 115 pins the
 * sentence, 116 pins the payload.
 *
 * 🔴 FOUR OTHER SURFACES STAY NAMED, and a guard that asserted "no name anywhere"
 * would go red on every one of them — which is how a guard gets relaxed until it
 * means nothing. §8.4's table: the notification to the removed member (named, to
 * them, about them), the moderator's own view of History and the Manage tab, the
 * super-admin console and `action_log` itself, and a tombstone on that member's
 * own removed post — where authorship was already on the post every member read.
 *
 * 🔑 WHY THE UNNAMING EXISTS AT ALL. Announcing "X was removed, for this reason"
 * to a community whose `roster_visibility` is `anonymous` tells everyone X was a
 * member. For a regular poster that is no new information; for a lurker who never
 * posted, the announcement is the only thing that ever revealed they were in the
 * room, and it arrives on their way out with a reason attached.
 */

/** Exactly the fields a sentence needs. A whole row carries an id and a timestamp that decide nothing. */
export interface HistoryLine {
  action: string
  /** Who performed THIS action. On a reversal that is the EV decider. */
  actorName: string | null
  /**
   * 🔴 ON A REVERSAL, THE MODERATOR WHOSE ACTION WAS REVERSED — resolved
   * server-side through `action_log.reverses_entry_id`. Building the sentence
   * from `actorName` instead told a community, by name, that the EV moderator
   * performed the removal he had just undone. Caught in the final review.
   */
  reversedActorName?: string | null
  /** 🔴 Without it, a restored POST was announced as a reinstated MEMBER. */
  targetType?: string | null
  /** NULL means the viewer may not have it — render the unnamed form, never "null". */
  subjectName: string | null
  reasonLabel: string | null
  reasonNote: string | null
  viewerIsModerator: boolean
}

/** Used wherever a name failed to resolve. A moderator's account can be deleted. */
const SOMEONE = 'a moderator'

export function historyLine(entry: HistoryLine): string {
  const actor = entry.actorName?.trim() || SOMEONE
  const why = entry.reasonLabel?.trim()
  const because = why ? ` — ${why}` : ''

  switch (entry.action) {
    case 'community_remove_member': {
      // 🔴 The unnamed form is not a degraded version of the named one: the
      //    community still sees the moderator's pattern, which is what the
      //    scrutiny is for, without undoing a setting it already made.
      const subject = entry.subjectName?.trim() || 'a member'
      return `${actor} removed ${subject}${because}`
    }
    case 'community_remove_post':
      return `${actor} removed a post${because}`
    case 'appeal_upheld': {
      // 🔑 IT HAS TO READ SENSIBLY TO A MEMBER, NOT ONLY TO US (§8.4). EV
      //    overruling a moderator is the highest-power act in this design and is
      //    therefore the most visible one here — a status code would make the
      //    most important entry the least legible.
      // 🔴 AND IT HAS TO BE TRUE. `reversedActor`, never `actor`.
      const reversed = entry.reversedActorName?.trim() || SOMEONE
      return entry.targetType === 'post'
        ? `Empowered.vote restored a post ${reversed} removed${because}`
        : `Empowered.vote reinstated a member ${reversed} removed${because}`
    }
    case 'appeal_rejected': {
      const reversed = entry.reversedActorName?.trim() || SOMEONE
      return `Empowered.vote reviewed a removal by ${reversed} and upheld it${because}`
    }
    case 'appeal_read':
      // 🔴 NOT GROUPED WITH THE TWO BELOW, and the difference is the whole
      //    point of the entry. Those say "read this community" and are
      //    collapsed to one row per admin per UTC day; this names a single
      //    post under a single pending appeal and is kept row for row, so a
      //    SECOND moderator reading the same evidence is visible rather than
      //    folded into the first.
      // 🔑 It names no Empowered.vote individual, matching appeal_upheld and
      //    appeal_rejected above, and names no post, author or reason: the
      //    removal's own entry is already in this History, above this one.
      return 'Empowered.vote read a removed post while deciding an appeal'
    case 'admin_read':
    case 'queue_read':
      // 🔴 COLLAPSED PER ADMIN PER DAY, server-side. One visible entry per open
      //    would let an admin flood a community's History by navigating back and
      //    forth, burying a moderator's removals under the admin's own
      //    footsteps. The trail keeps every row; this surface does not.
      return 'An Empowered.vote administrator read this community'
    default:
      // A new action with no sentence must not render its raw key at a member.
      return 'A moderation action was recorded'
  }
}
