import { formatDistanceToNow } from 'date-fns'
import { useAdminCommunityFeed, useAdminCommunityRoster } from '../hooks/useAdminCommunityRead'
import { tombstoneState } from '../lib/tombstone'
import RemovalTombstone from './RemovalTombstone'
import CommunitySettings from './CommunitySettings'

/**
 * A super-admin reading inside a community — Phase 20-02, plan 3 §8.5.
 *
 * 🔴 THE FIRST LINE SAYS WHAT OPENING THIS DID, and it is not a dialog to click
 * past. The reach is legitimate because it is recorded; a page that recorded it
 * quietly would be the reach without the thing that justifies it. The sentence
 * is also what the invitation card and the governance page promised, in the one
 * place the promise is actually kept.
 *
 * ⚠ THE ROW IS ALREADY WRITTEN BY THE TIME THIS RENDERS. `admin_community_feed`
 * logs before it returns, so a reader who closes the page immediately has still
 * left the trace. That is deliberate: a trail that could be avoided by being
 * quick is not a trail.
 *
 * 🔑 IT REUSES THE SAME SHAPES, which is §11.16's whole argument for four DEFINER
 * mirrors over a widened RLS policy. If a second copy of the feed ever starts
 * growing in here, that call was wrong and the right answer is to say so.
 */
export default function AdminCommunityReader({
  communityId,
  communityName,
  userId,
  onClose,
}: {
  communityId: string
  communityName: string
  userId: string | null
  onClose: () => void
}) {
  const feed = useAdminCommunityFeed(communityId, userId)
  const roster = useAdminCommunityRoster(communityId, userId)
  const posts = feed.data?.pages.flatMap((p) => p.rows) ?? []
  const members = roster.data?.pages.flatMap((p) => p.rows) ?? []

  return (
    <div className="rounded-xl border border-gray-200/60 bg-white p-4 dark:border-white/[0.06] dark:bg-gray-900">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
            {communityName}
          </h2>
          {/* 🔴 The sentence, first, and in the same weight as everything else. */}
          <p className="mt-1 text-sm text-gray-700 dark:text-gray-300">
            Opening this recorded that you read inside this community. The entry names you, this
            community and the time, and its members can see it.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 rounded-lg border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
        >
          Close
        </button>
      </div>

      {/* 🔴 PER-COMMUNITY SETTINGS LIVE ON THIS CONSOLE TOO (§8.1), and the SAME
          component the community's own moderators use rather than a second one:
          set_community_settings already admits a platform moderator, so a second
          form would be two surfaces for one rule. */}
      <section className="mt-5 border-t border-gray-200 pt-4 dark:border-gray-800">
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
          Settings
        </h3>
        <CommunitySettings communityId={communityId} userId={userId} />
      </section>

      <h3 className="mt-5 mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
        Members ({members.length})
      </h3>
      <ul className="divide-y divide-gray-200 dark:divide-gray-800">
        {members.map((m) => (
          <li key={m.userId} className="py-1.5 text-sm text-gray-800 dark:text-gray-200">
            {m.displayName}
            {m.isModerator && (
              <span className="ml-2 text-xs text-gray-500 dark:text-gray-400">Moderator</span>
            )}
          </li>
        ))}
      </ul>
      {roster.hasNextPage && (
        <button
          type="button"
          onClick={() => void roster.fetchNextPage()}
          className="mt-2 rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
        >
          Show more members
        </button>
      )}

      <h3 className="mt-5 mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
        Conversations
      </h3>
      <div className="space-y-3">
        {posts.length === 0 && (
          <p className="text-sm text-gray-600 dark:text-gray-400">Nothing has been posted here.</p>
        )}
        {posts.map((post) =>
          tombstoneState(post) === 'removed' ? (
            <RemovalTombstone
              key={post.id}
              removerName={post.remover_name}
              reasonLabel={post.reason_label}
            />
          ) : (
            <div
              key={post.id}
              className="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
            >
              <p className="text-xs text-gray-600 dark:text-gray-400">
                {post.author.display_name} ·{' '}
                {formatDistanceToNow(new Date(post.created_at), { addSuffix: true })}
              </p>
              {post.title && (
                <p className="mt-1 text-sm font-semibold text-gray-900 dark:text-gray-100">
                  {post.title}
                </p>
              )}
              <p className="mt-1 whitespace-pre-wrap break-words text-sm text-gray-800 dark:text-gray-200">
                {post.body}
              </p>
            </div>
          ),
        )}
      </div>
      {feed.hasNextPage && (
        <button
          type="button"
          onClick={() => void feed.fetchNextPage()}
          className="mt-3 rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
        >
          Show more posts
        </button>
      )}
    </div>
  )
}
