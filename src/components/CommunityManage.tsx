import CommunityPeople from './CommunityPeople'
import type { CommunityInfo } from '../types/database'

/**
 * The community console — a Manage tab INSIDE the community, not a route.
 *
 * Chris picked this on 2026-12-29 over a `/moderate/:slug` route and over an
 * overlay: a moderator manages the space they are standing in, and a route takes
 * them out of it to do so (design §8.1).
 *
 * ⚠ THIS INCREMENT SHIPS THE PEOPLE GROUP ONLY. Settings (`roster_visibility`,
 * `allow_member_display`) and History (this community's action trail) arrive in
 * plan 3, which is where the data they read is created. Three groups is Chris's
 * decision; shipping an empty History tab now would be a surface that looks
 * broken rather than one that is not there yet.
 *
 * 🔴 ONLY THE ACTIVE COMMUNITY'S PANEL IS MOUNTED (AppShell), deliberately
 * breaking the mount-everything pattern the five geographic tabs use. Do not
 * copy that pattern in here.
 */
export default function CommunityManage({
  community,
  sliceType,
  userId,
}: {
  community: CommunityInfo
  sliceType: string | null
  userId: string | null
}) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900 sm:p-5">
      <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">People</h2>
      <p className="mt-1 mb-5 text-sm text-gray-600 dark:text-gray-400">
        Who is here, who has been asked, and who moderates.
      </p>
      <CommunityPeople community={community} sliceType={sliceType} userId={userId} />
    </section>
  )
}
