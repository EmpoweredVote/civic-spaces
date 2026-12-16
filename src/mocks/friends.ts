/**
 * Stands in for: the `useFriendsList()` read (civic_spaces.friendships joined to
 * connected_profiles) — real member data, which is off-limits for design work.
 *
 * These exist ONLY so /friends-harness.html can show the Friends panel in its
 * states for the light/dark x desktop/mobile check. Nothing in the app imports
 * this module. Every name is an obvious placeholder, and no avatar_url is set,
 * so the branded initial fallback is what gets checked — which is the part that
 * changed.
 */
import type { FriendProfile } from '../hooks/useFriends'

/** Ids are fixed strings so MemberAvatar's tint is the same in every screenshot. */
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
