import { useCommunityModerators } from '../hooks/useCommunityModerators'
import { HowCommunitiesWorkSection } from './HowCommunitiesWork'
import CommunityHistory from './CommunityHistory'

/**
 * "How communities work" for the open community, for any member of it.
 *
 * 🔴 THE TRAIL IS PART OF IT NOW, AND THAT IS §8.1's LIST, NOT AN ADDITION:
 * the governance page carries "who moderates here, WHAT HAS BEEN REMOVED AND
 * WHY, the plain statement that EV admins can read this space, and what is
 * recorded when one does." Until plan 3 the removal half was deliberately absent
 * rather than stubbed, because "nothing has been removed" would have been true
 * then and would have quietly become a lie the day removal shipped.
 *
 * 🔴 THE SAME COMPONENT THE MODERATOR SEES. It decides nothing about who is
 * asking; `community_history` does, server-side, and withholds the names a
 * member of an anonymous-roster community may not have.
 */
export default function CommunityGovernance({
  communityId,
  userId,
}: {
  communityId: string
  userId: string | null
}) {
  const { moderatorNames } = useCommunityModerators(communityId, userId)
  return (
    <section
      data-testid="community-governance"
      className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900 sm:p-5"
    >
      <HowCommunitiesWorkSection moderatorNames={moderatorNames} bare />
      <h3 className="mt-5 mb-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
        What has been removed here
      </h3>
      {/* 🔴 FIVE, THEN A CLICK. This panel sits ABOVE the feed; a trail rendered
          in full here buries the conversation the community exists for -- 51
          fixture entries made the mobile page 7684px tall, measured. The facts
          are the same ones the Manage group shows and the same ones the server
          decided to send. */}
      <CommunityHistory communityId={communityId} userId={userId} initialVisible={5} />
    </section>
  )
}
