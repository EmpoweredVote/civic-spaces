import { useState } from 'react'
import { formatDistanceToNow } from 'date-fns'
import { useCommunityHistory } from '../hooks/useCommunityHistory'
import { historyLine } from '../lib/communityHistory'

/**
 * What this community's moderators have done, and why — Phase 20-02, plan 3.
 *
 * 🔴 ONE SURFACE, MOUNTED TWICE, WITH NO PROP DECIDING WHAT IT SHOWS. §8.1: the
 * History group inside Manage and the member-facing governance panel are the
 * same thing — "the moderator's view adds the controls, not the facts." The
 * difference between the two renderings is the server's answer to who is asking.
 * Passing a `viewer` prop here would make the privilege a client decision.
 *
 * 🔴 AN EMPTY TRAIL SAYS SO, AND SAYS WHAT IT MEANS. "Nothing yet" on a surface
 * whose whole job is accountability has to be distinguishable from a surface
 * that failed to load, or the first reader to see it learns nothing from it
 * either way.
 *
 * 🔴 `initialVisible` IS A DISCLOSURE CONTROL, NOT A DIFFERENT SET OF FACTS.
 * The member-facing panel sits ABOVE the feed, so rendering a long trail in full
 * there buries the conversation the community is for -- measured on a fresh
 * clone: 51 fixture entries made the mobile page 7684px tall and pushed every
 * post below them. It shows the most recent few and expands on a click; the
 * Manage group passes nothing and shows them all. Both read the same rows from
 * the same query, and the server decides what is in them either way. §8.1's
 * "the same surface the community's own members see" is about the FACTS, and
 * they are identical -- one click, no different query, no second filter.
 */
export default function CommunityHistory({
  communityId,
  userId,
  initialVisible,
}: {
  communityId: string
  userId: string | null
  /** Show this many until the reader asks for more. Omitted: show everything. */
  initialVisible?: number
}) {
  const history = useCommunityHistory(communityId, userId)
  const [expanded, setExpanded] = useState(false)
  const all = history.data?.pages.flatMap((p) => p.rows) ?? []
  const capped = initialVisible !== undefined && !expanded
  const entries = capped ? all.slice(0, initialVisible) : all

  if (history.isLoading) {
    return <p className="text-sm text-gray-600 dark:text-gray-400">Loading…</p>
  }

  if (history.isError) {
    return (
      <p className="text-sm text-gray-700 dark:text-gray-300">
        This community&rsquo;s history could not be loaded just now.
      </p>
    )
  }

  if (entries.length === 0) {
    return (
      <p className="text-sm text-gray-600 dark:text-gray-400">
        Nothing has been removed here, and no administrator has read inside this community.
      </p>
    )
  }

  return (
    <div>
      <ul className="divide-y divide-gray-200 dark:divide-gray-800">
        {entries.map((entry) => (
          <li key={entry.entryId} className="py-2.5">
            <p className="text-sm text-gray-800 dark:text-gray-200">{historyLine(entry)}</p>
            {/* 🔑 The note sits BENEATH the sentence, never inside it: a reason is
                a required key plus OPTIONAL prose, and a moderator's own words
                must not be mistaken for the label the key resolves to. */}
            {entry.reasonNote && (
              <p className="mt-0.5 text-sm text-gray-600 dark:text-gray-400">{entry.reasonNote}</p>
            )}
            <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
              {formatDistanceToNow(new Date(entry.createdAt), { addSuffix: true })}
            </p>
          </li>
        ))}
      </ul>

      {/* The expander comes first: a reader who has not asked for the whole
          trail should not be offered another PAGE of it. */}
      {/* 🔴 `|| history.hasNextPage` IS THE WHOLE FIX. With the cap at 5 and a
          page whose collapse left 3, `all.length > entries.length` was FALSE and
          `capped` suppressed "Show more" -- so a member saw 3 entries and could
          not reach page 2 at all, while the Manage group (uncapped) could. That
          is exactly the member-vs-moderator asymmetry §8.1 says must not exist,
          and it is Review Focus 4 reappearing on the client after the server half
          was fixed. Caught in the final review. */}
      {capped && (all.length > entries.length || history.hasNextPage) && (
        <button
          type="button"
          data-testid="history-expand"
          onClick={() => setExpanded(true)}
          className="mt-3 rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
        >
          See everything that has happened here
        </button>
      )}

      {/* Once expanded, paging is offered however the cap was entered. */}
      {!capped && history.hasNextPage && (
        <button
          type="button"
          data-testid="history-more"
          onClick={() => void history.fetchNextPage()}
          disabled={history.isFetchingNextPage}
          className="mt-3 rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
        >
          {history.isFetchingNextPage ? 'Loading…' : 'Show more'}
        </button>
      )}
    </div>
  )
}
