/**
 * The invitation card's copy — Phase 20-02, plan 2, task 1.
 *
 * 🔴 THIS IS THE ONE PIECE OF COPY IN THIS DESIGN THAT CANNOT BE REVISED LATER,
 * and not because it is hard to edit: changing it changes the terms on people who
 * already accepted on the strength of it. It is the only place the promise in
 * design §2 is made to the person it is made about. Chris chose the full-terms
 * form on 2026-12-29 over two shorter drafts, and edited it. Ship these words.
 *
 * Design: docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md §8.3
 *
 * 🔴 IT LIVES HERE, NOT IN THE JSX, so a check can reach it — the 49a/49b
 * precedent. `replyClosedFallbackSentence` was inlined in a component and drifted
 * until the feed told a member that REPLYING was unavailable at the moment they
 * tried to POST; being inline is why no check could see it.
 * `check:write-access` 102 pins every fixed string, 103 pins the byline at four
 * counts, and 104 fails if any name becomes a literal in this file.
 *
 * 🔴 NO NAME IS WRITTEN HERE. Every name — the community's, a moderator's —
 * arrives as an argument. `check:write-access` 92 already fails on a community
 * display name as a literal in `src/`, because a name is a ROW VALUE; design §8.3
 * extends that to a person's. That is also why the name-bearing lines are
 * functions rather than entries in the frozen object.
 *
 * Five things in this card are decisions, not layout (§8.3):
 *  1. "EV admins" carries NO qualifier. An earlier draft read "EV admins —
 *     recorded each time"; Chris cut it: "recorded each time wasn't very clearly
 *     explained." 🔴 The logging is NOT cut — §8.5 is unchanged. What was cut is
 *     four words trying to carry it on a card with no room to explain them. It
 *     moves to "How communities work", where it can be said in sentences.
 *  2. The byline is GENERATED from the moderator list, never written.
 *  3. "Moderators", plural and unnamed, in the moderation block: "there may be
 *     multiple moderators and you'd have to repeat that line or list them all out."
 *  4. The moderation block states the power and the transparency TOGETHER.
 *  5. The membership/profile line stands ALONE, outside both lists — it answers a
 *     different question (what this does to your profile, not who can read this
 *     room), and the two lists are about read access only.
 */

/** Every fixed string on the card. Nothing here varies by community or person. */
export const CARD_COPY = {
  whoCanRead: 'WHO CAN READ THIS',
  whoCant: "WHO CAN'T",
  howModerationWorks: 'HOW MODERATION WORKS',

  /** The second bullet under WHO CAN READ THIS. No qualifier — see note 1 above. */
  evAdminsBullet: 'EV admins',

  cantBullets: ['Everyone else, signed in or not'],

  /**
   * Both halves, always together. The reach is not worth stating without the
   * check on it, and the check is not credible without the reach.
   */
  moderationBullets: [
    'Moderators can remove posts and remove members',
    'Every removal is shown to members, with the reason',
  ],

  /** Stands alone, outside both lists. */
  profileLine: 'Your membership stays off your profile unless you turn it on.',

  link: 'How communities work',
  accept: 'Accept',
  decline: 'Decline',
} as const

/** The card's title. `${name} invited you` — the community invites, not a person. */
export function invitationTitle(communityName: string): string {
  return `${communityName} invited you`
}

/** The first bullet under WHO CAN READ THIS. */
export function membersOfBullet(communityName: string): string {
  return `Members of ${communityName}`
}

/**
 * "Moderated by …", generated from the moderator list at any count.
 *
 * 🔴 THE ZERO CASE IS NOT HYPOTHETICAL and it is why this is tested at four
 * counts rather than one. A community whose moderators have all left would
 * otherwise render "Moderated by" and then nothing, on the one surface whose
 * words cannot be revised. `leave_community` refuses to let the last moderator
 * out (task 4), so this is the second line of defence, not the first.
 *
 * 🔴 The plural case is LIVE TODAY — EV Volunteer Team has two moderators — so a
 * byline exercised only at one name is `feedback_assertions_that_pass_on_one_case`.
 */
export function moderatorByline(names: readonly string[]): string {
  if (names.length === 0) return 'Moderated by this community'
  if (names.length === 1) return `Moderated by ${names[0]}`
  if (names.length === 2) return `Moderated by ${names[0]} and ${names[1]}`
  return `Moderated by ${names[0]} and ${names.length - 1} others`
}

/**
 * Shown where a community's membership is still reconciled by the accounts
 * engine, which is every community whose slice is not yet `slice_type =
 * 'community'` (constraint C10).
 *
 * 🔴 WHY THIS EXISTS AT ALL: the ev-accounts engine reconciles the volunteer
 * roster on EVERY `/assign`, deleting a membership whose role grant is absent.
 * So against such a community an accepted invite is silently deleted on the
 * invitee's next `/assign`, and a removal is silently undone AFTER it has been
 * announced with a reason attached — a member told they were removed, still in
 * the room. The server refuses these writes; this sentence is so a moderator
 * reads an explanation instead of a bare refusal.
 *
 * ⚠ It TAKES THE NAME. The design doc renders this sentence with a real
 * community's name in it; written that way here it would be a literal, and
 * guard 92 would fail on it — correctly.
 */
export function managedElsewhereNotice(communityName: string): string {
  return `${communityName} is still managed by the accounts system. Membership here moves once that changes.`
}

/**
 * "How communities work" — the page the card links to, and a surface a member
 * keeps after they accept.
 *
 * 🔴 THIS COPY LIVES HERE FOR THE SAME REASON THE CARD'S DOES. The first version
 * of it was three paragraphs inline in `InvitationCard.tsx`, six lines below the
 * canonical bullets, PARAPHRASING both of them with four words added — in a
 * component whose own docblock says it writes no copy of its own. That is
 * `replyClosedFallbackSentence` again: prose inline in JSX is prose no check can
 * reach, and two statements of one rule drift apart silently.
 *
 * 🔴 THE MODERATION SENTENCE REUSES `moderationBullets` VERBATIM rather than
 * restating them, so there is exactly one copy of what a moderator can do and
 * what is shown to members. Guard 102 pins the bullets; this reuses them.
 *
 * 🔴 IT IS WHERE "recorded each time" WENT. Chris cut those four words from the
 * card on 2026-12-29 — "recorded each time wasn't very clearly explained" — and
 * the logging was NOT cut with them (design §8.5). The third paragraph is the
 * explanation the card had no room for.
 */
export const GOVERNANCE_COPY = {
  heading: 'How communities work',

  moderation: (byline: string) =>
    `${byline}. Moderators are members of this community. ${CARD_COPY.moderationBullets[0]}; ${
      CARD_COPY.moderationBullets[1].charAt(0).toLowerCase() + CARD_COPY.moderationBullets[1].slice(1)
    }.`,

  adminRead:
    'Empowered.vote administrators can read inside this community. That is how a report about a moderator can be looked into at all — a space where only its own moderators could see would leave a member with nowhere to appeal to.',

  recorded:
    'When an administrator reads inside a community, the fact that they did is recorded: who read, which community, and when. The record is kept so that the reach can be reviewed rather than taken on trust.',
} as const
