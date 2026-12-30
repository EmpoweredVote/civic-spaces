import { useCommunityModerators } from '../hooks/useCommunityModerators'
import { HowCommunitiesWorkSection } from './HowCommunitiesWork'

/** "How communities work" for the open community, for any member of it. */
export default function CommunityGovernance({
  communityId,
  userId,
}: {
  communityId: string
  userId: string | null
}) {
  const { moderatorNames } = useCommunityModerators(communityId, userId)
  return <HowCommunitiesWorkSection moderatorNames={moderatorNames} />
}
