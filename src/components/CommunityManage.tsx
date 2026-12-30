import { useState } from 'react'
import CommunityPeople from './CommunityPeople'
import CommunityHistory from './CommunityHistory'
import CommunitySettings from './CommunitySettings'
import type { CommunityInfo } from '../types/database'

/**
 * The community console — a Manage tab INSIDE the community, not a route.
 *
 * Chris picked this on 2026-12-29 over a `/moderate/:slug` route and over an
 * overlay: a moderator manages the space they are standing in, and a route takes
 * them out of it to do so (design §8.1).
 *
 * 🔴 THREE GROUPS, NOT SIX FLAT SUB-TABS — Chris's click, same day. That it is
 * People · Settings · History is his decision; that they are a segmented control
 * inside one card rather than three stacked cards is the layout, which is not.
 *
 *
 * 🔴 ONLY THE ACTIVE COMMUNITY'S PANEL IS MOUNTED (AppShell), deliberately
 * breaking the mount-everything pattern the five geographic tabs use. Do not
 * copy that pattern in here.
 */
type Group = 'people' | 'settings' | 'history'

const GROUPS: ReadonlyArray<{ key: Group; label: string; blurb: string }> = [
  { key: 'people', label: 'People', blurb: 'Who is here, who has been asked, and who moderates.' },
  {
    key: 'settings',
    label: 'Settings',
    blurb: 'Who can see who is here, and what members may say about this community elsewhere.',
  },
  {
    key: 'history',
    label: 'History',
    blurb: 'What has been removed here, and why. Members see this too.',
  },
]

export default function CommunityManage({
  community,
  sliceType,
  userId,
}: {
  community: CommunityInfo
  sliceType: string | null
  userId: string | null
}) {
  const [group, setGroup] = useState<Group>('people')
  const active = GROUPS.find((g) => g.key === group) ?? GROUPS[0]!

  return (
    <section
      data-testid="community-manage"
      className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900 sm:p-5"
    >
      <div
        role="tablist"
        aria-label="Manage this community"
        className="mb-3 flex gap-1 rounded-lg bg-gray-100 p-1 dark:bg-gray-800"
      >
        {GROUPS.map((g) => (
          <button
            key={g.key}
            type="button"
            role="tab"
            aria-selected={group === g.key}
            onClick={() => setGroup(g.key)}
            // 🔴 SELECTED STATE KEEPS NEUTRAL TEXT. The signal is the surface
            //    behind it, not a recoloured label — and both halves of every
            //    colour pair are written out, never a `dark:` variant alone.
            className={
              group === g.key
                ? 'flex-1 rounded-md bg-white px-3 py-1.5 text-sm font-semibold text-gray-900 shadow-sm dark:bg-gray-900 dark:text-gray-100'
                : 'flex-1 rounded-md px-3 py-1.5 text-sm font-medium text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100'
            }
          >
            {g.label}
          </button>
        ))}
      </div>

      <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">{active.label}</h2>
      <p className="mt-1 mb-5 text-sm text-gray-600 dark:text-gray-400">{active.blurb}</p>

      {group === 'people' && (
        <CommunityPeople community={community} sliceType={sliceType} userId={userId} />
      )}
      {group === 'settings' && <CommunitySettings communityId={community.id} userId={userId} />}
      {group === 'history' && <CommunityHistory communityId={community.id} userId={userId} />}
    </section>
  )
}
