import type { TabKey, SliceType } from '../types/database'

/**
 * The tab key for a community, and the way back out of it.
 *
 * 🔴 TYPE-ONLY IMPORTS HERE, NOTHING ELSE. `scripts/check-write-access.mjs` loads
 * this module through `node --experimental-strip-types` to assert on the real
 * encoding rather than a transcription of it. A runtime import — React, supabase,
 * anything with a side effect — makes that impossible and the guard goes blind.
 * `writeAccess.ts` carries the same rule for the same reason.
 *
 * 🔴 THE KEY IS THE COMMUNITY'S ID, NEVER ITS NAME. Two communities may legitimately
 * share a display name (two PTAs, two chapters), and a name is editable besides. A
 * name-keyed tab would route both to whichever one the lookup found first.
 *
 * The prefix is what keeps a geographic key out: `parseCommunityTab('city')` is
 * `null`, and so is a `cs_active_tab` of `'volunteer'` left in localStorage from
 * before this phase. That is the stale-key fallback working, not an edge case.
 */

const COMMUNITY_TAB_PREFIX = 'community:'

export type CommunityId = string

export function communityTabKey(id: CommunityId): TabKey {
  return `${COMMUNITY_TAB_PREFIX}${id}` as TabKey
}

/** The community id inside a tab key, or null when this is not a community tab. */
export function parseCommunityTab(key: string): CommunityId | null {
  if (!key.startsWith(COMMUNITY_TAB_PREFIX)) return null
  const id = key.slice(COMMUNITY_TAB_PREFIX.length)
  return id.length > 0 ? id : null
}

export function isCommunityTab(key: string): boolean {
  return parseCommunityTab(key) !== null
}

/**
 * Which of the viewer's own tabs a post in `sliceId` belongs to, or null.
 *
 * 🔴 COMMUNITIES ARE CHECKED FIRST, and the order is the whole point. EV
 * Volunteers' slice is still `slice_type = 'volunteer'` until increment A1, so it
 * is BOTH a community and an entry in the type-keyed `slices` record. Scanning the
 * record first returns the tab key `'volunteer'`, which no longer names a tab: the
 * shell would set `activeTab` to it, find no panel for it and no community for it,
 * and paint a banner over an empty column — with nothing to correct it, because
 * the stale-tab effect sees `onScreenSlices['volunteer']` and concludes the tab is
 * fine. A notification or a shared link is the only URL the feed has; this is the
 * function that makes one resolve.
 *
 * A community whose slice type IS `'community'` is not in the record at all, so
 * without this it falls through to the public path, which never answers for a
 * private space — the member is told their own post is unavailable.
 */
export function resolveOwnTab(
  sliceId: string,
  slices: Partial<Record<SliceType, { id: string }>>,
  communities: readonly { id: string; sliceId: string }[],
): TabKey | null {
  const community = communities.find((c) => c.sliceId === sliceId)
  if (community) return communityTabKey(community.id)

  for (const [tabKey, info] of Object.entries(slices)) {
    if (info?.id === sliceId) return tabKey as TabKey
  }
  return null
}
