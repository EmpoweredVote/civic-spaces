import type { TabKey } from '../types/database'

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
