import { CARD_COPY, GOVERNANCE_COPY, moderatorByline } from '../lib/invitationCard'

/**
 * The governance panel: who moderates here, who can read, and what an admin read
 * records.
 *
 * 🔴 A MEMBER SURFACE, NOT ONLY AN INVITE ONE. Design §8.1 lists it beside
 * Invitations and Leave — i.e. for people who have already joined. It shipped as
 * a private function inside `InvitationCard`, so a member who accepted and later
 * wanted to re-read the terms had nowhere to go: the card was gone and nothing
 * else carried them.
 *
 * ⚠ The removal trail is plan 3's and is deliberately ABSENT rather than stubbed.
 * An empty "nothing has been removed" list would be true today and would quietly
 * become a lie the day removal ships.
 */
export default function HowCommunitiesWork({
  moderatorNames,
  className = '',
}: {
  moderatorNames: string[]
  className?: string
}) {
  return (
    <div
      className={`space-y-3 rounded-lg bg-gray-50 p-4 text-sm text-gray-700 dark:bg-gray-800/60 dark:text-gray-300 ${className}`}
    >
      <p>{GOVERNANCE_COPY.moderation(moderatorByline(moderatorNames))}</p>
      <p>{GOVERNANCE_COPY.adminRead}</p>
      <p>{GOVERNANCE_COPY.recorded}</p>
    </div>
  )
}

/**
 * The same panel with its own heading, for a surface that is not a card.
 *
 * `bare` drops the outer card for a caller that is already one — CommunityGovernance
 * wraps this and the removal trail together, because §8.1 lists them as one page.
 */
export function HowCommunitiesWorkSection({
  moderatorNames,
  bare = false,
}: {
  moderatorNames: string[]
  bare?: boolean
}) {
  const inner = (
    <>
      <h2 className="mb-3 text-base font-semibold text-gray-900 dark:text-gray-100">
        {CARD_COPY.link}
      </h2>
      <HowCommunitiesWork moderatorNames={moderatorNames} />
    </>
  )
  if (bare) return inner
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900 sm:p-5">
      {inner}
    </section>
  )
}
