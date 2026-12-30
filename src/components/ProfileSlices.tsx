import type { SliceType, SliceInfo } from '../types/database'
import { useProfileCommunities } from '../hooks/useProfileCommunities'

/**
 * 🔴 NO COMMUNITY IN **THIS** LIST, and that is the design, not an omission
 * (Phase 20, §7.5). `subjectSlices` comes from `useProfileSlices`, which reads
 * another member's `slice_members` and gets zero rows, because the only policy on
 * that table returns the caller's own. THAT is what keeps membership off profiles,
 * and it must not be "completed" or "fixed" by widening the policy.
 *
 * 🔴 COMMUNITIES REACH A PROFILE BY A DIFFERENT ROAD ENTIRELY (plan 3 §8.8):
 * `profile_communities`, a DEFINER that evaluates all three terms server-side --
 * the community's `allow_member_display`, the member's own row, and whether this
 * viewer satisfies its scope. It is rendered BELOW as its own section, from its
 * own query, and this component never filters it. One member must not be able to
 * out a group.
 */
const DISPLAY_ORDER: Exclude<SliceType, 'community'>[] = ['city', 'county', 'state', 'federal', 'unified', 'volunteer']

const LABEL_MAP: Record<Exclude<SliceType, 'community'>, string> = {
  city: 'City',
  county: 'County',
  state: 'State',
  federal: 'Federal',
  unified: 'Unified',
  volunteer: 'Volunteer',
}

function SharedSliceChip() {
  return (
    <span className="flex items-center gap-1">
      <span className="w-1.5 h-1.5 rounded-full bg-brand-light flex-shrink-0" aria-hidden="true" />
      <span className="text-xs text-brand dark:text-brand-light">you&apos;re here too</span>
    </span>
  )
}

interface ProfileSlicesProps {
  subjectSlices: Partial<Record<SliceType, SliceInfo>>
  viewerSlices: Partial<Record<SliceType, SliceInfo>>
  isSelf: boolean
}

export default function ProfileSlices({ subjectSlices, viewerSlices, isSelf }: ProfileSlicesProps) {
  const presentSlices = DISPLAY_ORDER.filter((type) => subjectSlices[type] != null)

  return (
    <div>
      <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Slice Memberships</h2>
      {presentSlices.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">No slice memberships</p>
      ) : (
        <div className="flex flex-col divide-y divide-gray-100 dark:divide-gray-800">
          {presentSlices.map((type) => {
            const isShared = !isSelf && subjectSlices[type] != null && viewerSlices[type] != null
            return (
              <div key={type} className="flex items-center justify-between py-2.5">
                <span className="text-sm text-gray-800 dark:text-gray-200">{LABEL_MAP[type]}</span>
                {isShared && <SharedSliceChip />}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}


/**
 * The communities this profile may show THIS viewer — plan 3 §8.8.
 *
 * 🔴 EVERY TERM WAS APPLIED BEFORE THESE ROWS EXISTED. There is nothing to
 * filter here and filtering here would mean they had already arrived.
 *
 * ⚠ THE EMPTY CASE RENDERS NOTHING AT ALL — not "no communities". "This person
 *   is in no communities" and "this person is in communities you may not see"
 *   must be indistinguishable, or the absence itself discloses something.
 */
export function ProfileCommunities({
  userId,
  viewerId,
}: {
  userId: string
  viewerId: string | null
}) {
  const { data: communities } = useProfileCommunities(userId, viewerId)
  if (!communities || communities.length === 0) return null

  return (
    <div>
      <h2 className="mb-2 text-sm font-semibold text-gray-700 dark:text-gray-300">Communities</h2>
      <ul className="flex flex-wrap gap-2">
        {communities.map((c) => (
          <li
            key={c.communityId}
            className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700 dark:bg-gray-800 dark:text-gray-300"
          >
            {c.name}
          </li>
        ))}
      </ul>
    </div>
  )
}
