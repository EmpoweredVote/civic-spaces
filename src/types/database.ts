export type SliceType = 'federal' | 'state' | 'county' | 'city' | 'unified' | 'volunteer' | 'community'

/** The five geographic tabs. Closed, and it stays closed. */
export type GeoTabKey = 'city' | 'county' | 'state' | 'federal' | 'unified'

/**
 * 🔴 `TabKey` IS NO LONGER A CLOSED UNION, and that is the point (Phase 20).
 *
 * A community is a row, so the set of tabs is data rather than a literal. Widening
 * this is what makes `tsc -b` enumerate every site that assumed six strings — a
 * better inventory than a grep, and the reason the widening came before the work.
 *
 * `volunteer` is deliberately ABSENT. EV Volunteers is a community now; its slice
 * keeps `slice_type = 'volunteer'` in the database until increment A1, but on screen
 * it is `community:<id>` like any other. A `cs_active_tab` of `'volunteer'` left in
 * localStorage from before this phase parses to nothing and falls back — see
 * `parseCommunityTab` in `src/lib/communityTabs.ts`.
 */
export type TabKey = GeoTabKey | `community:${string}`

/**
 * One community as the UI needs it: the row, plus whether this viewer moderates it.
 *
 * `iconUrl` is null for every community until an asset is licensed (Braver Angels'
 * own brand guide forbids lifting their mark out of the lockup). A null icon is the
 * COMMON CASE, not an error state — render the name, reserve nothing.
 */
export interface CommunityInfo {
  id: string
  sliceId: string
  slug: string
  name: string
  tagline: string | null
  iconUrl: string | null
  isModerator: boolean
}

export interface SliceInfo {
  id: string
  sliceType: SliceType
  geoid: string
  /**
   * 🔴 Null for a VISITED PLACE, which has no `slices` row to count. Phase 17
   * must not invent one: a sentinel slice carrying 0 would state "0 members in
   * this slice" about a real jurisdiction — a confident false fact, the exact
   * class of bug Phase 17 exists to delete.
   *
   * Widened rather than defaulted on purpose. The compiler is what finds every
   * surface that RENDERS the count, and it found two: `HeroBanner`'s fact chip
   * and `SliceTabBar`'s active-tab subtitle. The second is below `lg` only, so a
   * phone would have been the one place the false number showed.
   */
  memberCount: number | null
  siblingIndex: number
  photoUrl?: string | null
}

export interface Slice {
  id: string
  slice_type: SliceType
  geoid: string
  sibling_index: number
  current_member_count: number
  created_at: string
}

export interface SliceMember {
  id: string
  user_id: string
  slice_id: string
  joined_at: string
}

export interface ConnectedProfile {
  user_id: string
  display_name: string
  avatar_url: string | null
  tier: 'connected' | 'inform' | 'empowered'
  account_standing: 'active' | 'suspended'
  is_suspended: boolean
  created_at: string
  updated_at: string
}

export interface EditHistoryEntry {
  body: string
  edited_at: string
}

export interface Post {
  id: string
  slice_id: string
  user_id: string
  title: string | null
  body: string
  reply_count: number
  edit_history: EditHistoryEntry[]
  created_at: string
  updated_at: string
  is_deleted: boolean
  /**
   * 🔴 THE THIRD STATE. `is_deleted` alone cannot tell an author withdrawing
   * their own words from an authority taking them down — `useDeletePost` sets
   * exactly the bit `mod_action`'s remove branch sets. A removal sets this too.
   *
   * NULL on every post removed before 20261230000000, deliberately and with no
   * backfill: those rows carry no actor and no reason, so a marker drawn from
   * them would render an accusation with a blank subject. `src/lib/tombstone.ts`
   * is the only thing that may read these two; never branch on them inline.
   */
  removed_by: string | null
  /** Set with `removed_by` and never without it (CHECK `posts_removal_is_whole`). */
  reason_key: string | null
}

export interface Reply {
  id: string
  post_id: string
  parent_reply_id: string | null
  user_id: string
  body: string
  created_at: string
  updated_at: string
  is_deleted: boolean
}

/**
 * What a card needs to know about whoever wrote a post or reply.
 *
 * 🔴 `tier` is OPTIONAL as of Phase 18. The public RPCs do not return it (D-34
 * withholds it from readers with no account), and `useFeed` has in fact never
 * supplied it on the fallback path either — it builds `{ display_name: DELETED_MEMBER_NAME,
 * avatar_url: null }` and casts. Optional is what was already true at runtime.
 * Both render sites compare it to `'empowered'`, so undefined simply shows no badge.
 */
export type PostAuthor = Pick<ConnectedProfile, 'display_name' | 'avatar_url'> & {
  tier?: ConnectedProfile['tier']
}

/**
 * 🔴 `user_id` is NULLABLE here and NOT on `Post`, which is the whole point.
 *
 * Phase 18's public RPCs return the author's id only where D-48/D-49 say the viewer
 * may have it: a member of that slice, or a friend of that author. Everyone else gets
 * null, and null means "render the handle as plain text" — no avatar, no /profile/
 * link, no friend affordance. Never a sentinel string and never `''`.
 *
 * Widening it here rather than on `Post` keeps every write path (useCreatePost,
 * moderation, the delete hooks) typed as it was, and points `tsc` at exactly the
 * five read sites that have to make the decision. That list being short is why this
 * is a type change and not a convention.
 *
 * `edit_history` is optional for the same reason: the public RPCs do not return it,
 * and synthesising `[]` would tell a reader "never edited" about a post we were not
 * told about. Undefined renders identically and does not lie.
 */
export type PostWithAuthor = Omit<Post, 'user_id' | 'edit_history'> & {
  user_id: string | null
  edit_history?: EditHistoryEntry[]
  /**
   * The two DISPLAY halves of a tombstone, resolved server-side beside
   * `removed_by` / `reason_key` (the two member feed RPCs) or client-side from
   * the profiles a surface already fetched (the thread).
   *
   * 🔴 OPTIONAL, AND BOTH CAN BE NULL ON A GENUINE REMOVAL. `remover_name` comes
   * from a LEFT JOIN on `connected_profiles`, so it is NULL for a moderator whose
   * account was deleted. `tombstoneLine` degrades to a true sentence rather than
   * to a blank subject; never render these two directly.
   */
  remover_name?: string | null
  reason_label?: string | null
  author: PostAuthor
}

export type ReplyWithAuthor = Omit<Reply, 'user_id'> & {
  user_id: string | null
  author: PostAuthor
}

// ---- Phase 3: Social Graph types ----

export type FriendshipStatus = 'REQ_LOW' | 'REQ_HIGH' | 'FRIEND'

export interface Friendship {
  user_low: string
  user_high: string
  status: FriendshipStatus
  created_at: string
  updated_at: string
}

export interface Follow {
  follower_id: string
  target_id: string
  created_at: string
}

export type BoostedPost = Post & {
  boosted_at: string
}

/**
 * 🔴 Derived from PostWithAuthor, not from BoostedPost, so the nullable `user_id`
 * and optional `edit_history` rules exist once. SliceFeedPanel renders both kinds
 * through the same PostCard; two independent author shapes feeding one component is
 * how they drift, and the drift would show up as a disclosure rather than an error.
 */
export type BoostedPostWithAuthor = PostWithAuthor & {
  boosted_at: string
}

export type RelationshipState = 'none' | 'pending_sent' | 'pending_received' | 'friends'

// ---- Phase 4: Notifications types ----

/**
 * 🔴 A UNION, AND IT STAYS ONE -- unlike FlagCategory, which plan 1 widened to
 * `string` on the opposite reasoning. The two look alike and are opposites: a
 * moderation reason is DATA a super-admin adds as a row, while an event type
 * needs a render branch in NotificationItem.tsx to mean anything, so a value
 * with no branch is a bug this union correctly refuses. A notification written
 * with a type the client cannot render is a blank row in the bell.
 * check:write-access 105 pins this against the migration's CHECK and the branch.
 */
export type NotificationEventType =
  | 'reply'
  | 'friend_request'
  | 'friend_accepted'
  | 'warn'
  | 'community_invite'
  // ── Phase 20-02 plan 3 ──────────────────────────────────────────────────
  // 🔑 THREE, not the two §8.4 names. Its list leaves the REMOVAL notification
  // §8.4 itself requires with no type of its own, and `warn` cannot serve it:
  // assertion 110 lists `warn` TERMINAL precisely because it has no destination,
  // and this one's whole job is to carry an Appeal action.
  /** To the person a removal happened to — a post or a membership, with the reason. */
  | 'moderation_removed'
  /** To the appellant, upheld or rejected. */
  | 'appeal_decided'
  /** To the moderator who was overruled, and why. */
  | 'moderation_reversed'

/** A row of `civic_spaces.community_invites`, as a moderator reads it. */
export interface CommunityInvite {
  id: string
  communityId: string
  inviteeId: string
  inviterId: string
  status: 'pending' | 'accepted' | 'declined' | 'revoked'
  createdAt: string
  respondedAt: string | null
}

/**
 * What `my_community_invites` returns -- the invitation CARD's shape, which is
 * NOT the table row.
 * 🔴 These are two types on purpose. The invitee cannot read `communities`,
 * `community_moderators` or `slice_members`, so the name, the tagline and the
 * moderator list cannot be joined client-side and arrive from the DEFINER
 * instead. One merged type would have to make most fields optional and would
 * then guarantee nothing on either path.
 */
/** One row of a community's roster. An ATTRIBUTION projection: suspended members are present. */
export interface RosterMember {
  userId: string
  displayName: string
  avatarUrl: string | null
  tier: string | null
  joinedAt: string
  isModerator: boolean
  canInvite: boolean
}

/**
 * One row of the super-admin's cross-community trail.
 *
 * 🔴 ALWAYS NAMED. §8.4's table: the super-admin console and `action_log`
 * itself are two of the four surfaces the unnaming does NOT cover.
 * `subject_named` governs what a COMMUNITY sees, not what an audit does.
 */
export interface AdminTrailEntry {
  entryId: string
  action: string
  actorName: string | null
  subjectName: string | null
  communityName: string | null
  reasonLabel: string | null
  reasonNote: string | null
  createdAt: string
}

/**
 * What `my_moderation_action` tells the SUBJECT of a removal about it.
 *
 * 🔴 THE MODERATOR IS NOT IN THIS SHAPE, and that is the decision. §8.4's
 * table names the moderator to the COMMUNITY (History) and on the tombstone; the
 * appeal surface is about what happened to the person reading it. A field here
 * would be a name the server deliberately did not send.
 */
export interface ModerationActionView {
  entryId: string
  action: 'community_remove_post' | 'community_remove_member'
  communityName: string | null
  reasonLabel: string | null
  reasonNote: string | null
  createdAt: string
  /** null = never appealed. */
  appealStatus: 'pending' | 'upheld' | 'rejected' | null
  decisionNote: string | null
  /**
   * 🔴 TWO READERS REACH THIS ROW: the person it happened to, and the
   * moderator who did it (who is sent here by `moderation_reversed`). The server
   * decides which, under `current_user_id()`. The page must not tell the second
   * one that they were removed.
   */
  viewerIsSubject: boolean
}

/**
 * One row of a community's History.
 *
 * 🔴 `subjectName` IS NULL WHERE THE VIEWER MAY NOT HAVE IT, decided and applied
 * by `community_history` server-side. It is not an optional field the client may
 * choose to render -- a name that reaches the browser has reached the viewer.
 */
export interface HistoryEntry {
  entryId: string
  action: string
  actorName: string | null
  /** On a reversal: the moderator whose action was reversed. See communityHistory.ts. */
  reversedActorName: string | null
  targetType: string | null
  subjectName: string | null
  reasonLabel: string | null
  reasonNote: string | null
  createdAt: string
  viewerIsModerator: boolean
}

/** One row of `community_invite_list` -- what a moderator sees of what was sent. */
export interface SentInvite {
  inviteId: string
  inviteeName: string
  inviterName: string
  status: 'pending' | 'accepted' | 'declined' | 'revoked'
  createdAt: string
  respondedAt: string | null
}

export interface PendingInvite {
  inviteId: string
  communityId: string
  communityName: string
  communityTagline: string | null
  moderatorNames: string[]
  inviterName: string
  createdAt: string
}

// ---- Phase 5: Moderation & Safety types ----

/**
 * A key in `civic_spaces.moderation_reasons`, not a closed set.
 *
 * 🔴 THIS WAS A UNION OF THE FOUR SEED VALUES, AND THAT WAS A THIRD COPY OF THE
 * VOCABULARY. Since 20261229010000 the list lives in one table and `flags.category`
 * is an FK into it, so adding a reason is a row. A union here could not be kept in
 * step with that table, and would not fail loudly when it drifted: the value arrives
 * through a cast of `data`, so a fifth reason would simply be typed as something it
 * is not. `check:write-access` 96 goes red if the union comes back.
 *
 * Use `useModerationReasons` for what may be chosen and `useReasonLabels` to resolve
 * a key already written to a row — including retired ones.
 */
export type FlagCategory = string
export type FlagStatus = 'pending' | 'resolved' | 'dismissed'

export interface Flag {
  id: string
  content_id: string
  content_type: 'post' | 'reply'
  reporter_id: string
  category: FlagCategory
  detail: string | null
  status: FlagStatus
  created_at: string
}

export interface Block {
  blocker_id: string
  blocked_id: string
  created_at: string
}

/**
 * The removed post behind one pending appeal — what `appeal_read_post` returns.
 *
 * 🔑 FOUR FIELDS, AND NO AUTHOR. The queue item beside it already names the
 * appellant, who IS the author of a removed post; repeating it here would put a
 * second person on the card. This is the evidence, not a second thread view.
 */
export interface AppealEvidence {
  postId: string
  title: string | null
  body: string
  createdAt: string
}

export interface ModQueueItem {
  /**
   * 🔴 THE QUEUE HOLDS TWO KINDS OF THING SINCE PLAN 3. An appeal is an item
   * here beside a flag (§8.4) rather than a second surface, because a platform
   * moderator who is not a super-admin needs it without the rest of the admin
   * route -- and because two queues is two things to forget to work.
   */
  item_type: 'flag' | 'appeal'
  content_id: string
  content_type: 'post' | 'reply' | 'user'
  body: string
  title: string | null
  author_id: string
  post_created_at: string
  flag_count: number
  flag_categories: FlagCategory[]
  first_flagged_at: string
  priority: 'high' | 'normal'
  /**
   * 🔴 WHICH COMMUNITY THIS CAME FROM, null for a geographic slice. C7: a
   * flagged post inside a private community ALREADY surfaced its body to any
   * platform moderator, unlabelled -- so a moderator could not tell whose space
   * they were reading. The label is half the fix; the logged read is the other.
   */
  community_id: string | null
  community_name: string | null
  /** Appeal items only. */
  appeal_id: string | null
  appellant_name: string | null
  appeal_statement: string | null
  /** The reason the original removal was filed under. */
  reason_label: string | null
}

/** What `mod_action` may be asked to do. Unchanged — the platform's four. */
export type ModAction = 'remove' | 'dismiss' | 'warn' | 'suspend'

/**
 * Everything the ONE trail can record (C6, §8.4, §8.5). Wider than `ModAction`
 * because a community moderator's removals, an EV admin's reads and an appeal's
 * two outcomes all land in the same table — anti-goal: "a second audit trail."
 */
export type LoggedAction =
  | ModAction
  | 'community_remove_post'
  | 'community_remove_member'
  | 'admin_read'
  | 'queue_read'
  | 'appeal_upheld'
  | 'appeal_rejected'

export interface ActionLogEntry {
  id: string
  moderator_id: string
  action: LoggedAction
  target_type: 'post' | 'reply' | 'user' | 'community'
  target_id: string
  flag_ids: string[]
  /**
   * The prose half of a reason. 🔑 There is no `reason_note` column: `mod_action`
   * already wrote `notes`, and a second prose column gives a reason two places to
   * hide and a Community Council two columns to read.
   */
  notes: string | null
  /** NULL for a platform action; the community for everything a moderator does inside one. */
  community_id: string | null
  /**
   * Required by CHECK for the two removal actions, NULL for everything else.
   * 🔴 Resolve it WITHOUT filtering `is_active` — a retired reason must keep
   * resolving for the rows already filed under it (§8.7).
   */
  reason_key: string | null
  /**
   * Whether this removal may name its subject: `roster_visibility = 'members'`
   * **as it was at the moment of removal**. Stored, never re-derived, so flipping
   * that setting cannot retroactively name someone removed under the other one.
   */
  subject_named: boolean | null
  created_at: string
}

export interface Notification {
  id: string
  recipient_id: string
  event_type: NotificationEventType
  actor_id: string
  actor_ids: string[]
  reference_id: string
  reference_excerpt: string | null
  event_count: number
  is_read: boolean
  group_window: string
  created_at: string
  updated_at: string
}
