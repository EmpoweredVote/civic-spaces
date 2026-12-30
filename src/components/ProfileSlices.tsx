import type { SliceType, SliceInfo } from '../types/database'

/**
 * 🔴 NO COMMUNITY HERE, and that is the design, not an omission (Phase 20, §7.5).
 * A community is private: whether a member shows one on their profile is their own
 * choice, scoped and overridable by the community, and it is evaluated SERVER-SIDE
 * in 20-04 — never by this component filtering a list it was already handed. Today
 * it cannot leak anyway, because `useProfileSlices` reads another member's
 * `slice_members` and the only policy on that table returns the caller's own rows.
 * Do not "complete" this list.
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
