/**
 * Stands in for: the member reads behind the two nav-rail panels —
 * `useFriendsList()` (civic_spaces.friendships joined to connected_profiles)
 * and `useMemberDirectory()` / `useMemberSearch()` (slice_members joined to the
 * same table). That is real member data, which is off-limits for design work.
 *
 * These exist ONLY so /panel-harness.html can show both panels in their states
 * for the light/dark x desktop/mobile check. Nothing in the app imports this
 * module. Every name is an obvious placeholder, and no avatar_url is set, so
 * the branded initial fallback is what gets checked — which is the part that
 * changed.
 */
import type { FriendProfile } from '../hooks/useFriends'

/**
 * Ids are fixed strings so MemberAvatar's tint is the same in every screenshot,
 * and the initials vary so the four tints can actually be judged. A roster of
 * identical initials made the palette look like noise with no meaning in it.
 */
export const MOCK_FRIENDS: FriendProfile[] = [
  { user_id: 'mock-0001', display_name: 'A. Sample Member', avatar_url: null, tier: 'empowered' },
  { user_id: 'mock-0002', display_name: 'B. Sample Member', avatar_url: null, tier: 'connected' },
  { user_id: 'mock-0003', display_name: 'C. Sample Member', avatar_url: null, tier: 'connected' },
  { user_id: 'mock-0004', display_name: 'D. Sample Member', avatar_url: null, tier: 'empowered' },
  { user_id: 'mock-0005', display_name: 'E. Sample Member', avatar_url: null, tier: 'connected' },
  { user_id: 'mock-0006', display_name: 'F. Sample Member', avatar_url: null, tier: 'connected' },
  { user_id: 'mock-0007', display_name: 'G. Sample Member', avatar_url: null, tier: 'connected' },
  // Long enough to prove the name truncates instead of pushing the chevron out.
  {
    user_id: 'mock-0008',
    display_name: 'H. Sample Member With A Very Long Display Name Indeed',
    avatar_url: null,
    tier: 'empowered',
  },
]

export const MOCK_REQUESTS: FriendProfile[] = [
  { user_id: 'mock-0101', display_name: 'P. Sample Requester', avatar_url: null, tier: 'connected' },
  { user_id: 'mock-0102', display_name: 'Q. Sample Requester', avatar_url: null, tier: 'empowered' },
]

/**
 * A directory page. Longer than the friends list on purpose: the directory
 * pages at 50 and the friends list does not page at all, so this is the one
 * that has to prove a long scroll and a "Load more" that does not collide with
 * the end of the sheet.
 */
export const MOCK_DIRECTORY: FriendProfile[] = Array.from({ length: 24 }, (_, i) => ({
  user_id: `mock-dir-${String(i).padStart(4, '0')}`,
  display_name: `${String.fromCharCode(65 + (i % 26))}${i} Sample Member`,
  avatar_url: null,
  tier: i % 5 === 0 ? ('empowered' as const) : ('connected' as const),
}))

/** Exactly 50, to exercise the "first 50 matches" cap the search hook imposes. */
export const MOCK_SEARCH_CAPPED: FriendProfile[] = Array.from({ length: 50 }, (_, i) => ({
  user_id: `mock-search-${String(i).padStart(4, '0')}`,
  display_name: `${String.fromCharCode(65 + (i % 26))}${i} Sample Match`,
  avatar_url: null,
  tier: 'connected' as const,
}))
