import { useState } from 'react'
import { useModQueue, useModAction } from '../hooks/useModQueue'
import { useModerationReasons } from '../hooks/useModerationReasons'
import type { ModAction, FlagCategory } from '../types/database'

interface ModeratorQueueProps {
  onClose: () => void
}


/**
 * The alarm pill, in both schemes — the queue count in the header and the HIGH
 * priority mark on an item. One constant because they are the same signal twice
 * and drifted apart the moment one of them was edited alone.
 *
 * `red-100`/`red-700` has no dark counterpart worth having: red-100 is nearly
 * white, so the pill becomes a bright slab on gray-900. In dark it is the brand
 * coral on a tint of itself, matching the flag mark (FlagButton, 2026-12-28).
 */
const COUNT_PILL = 'bg-red-100 text-red-700 dark:bg-brand-coral/15 dark:text-brand-coral'

/** Its quiet twin — NORMAL priority, and the flag-category chips. */
const NEUTRAL_PILL = 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'

export default function ModeratorQueue({ onClose }: ModeratorQueueProps) {
  const [currentIndex, setCurrentIndex] = useState(0)
  const [categoryFilter, setCategoryFilter] = useState<string>('')
  const { reasons } = useModerationReasons('flag')
  const { data = [], isLoading } = useModQueue({
    status: 'pending',
    category: categoryFilter || undefined,
  })
  const modAction = useModAction()

  function handleAction(action: ModAction) {
    const item = data[currentIndex]
    if (!item) return
    modAction.mutate(
      { p_action: action, p_content_id: item.content_id, p_content_type: item.content_type, p_user_id: item.author_id },
      {
        onSuccess: () => {
          // Advance to next item, wrap to 0 if at end
          setCurrentIndex((prev) => (prev >= data.length - 1 ? 0 : prev))
        },
      },
    )
  }

  const item = data[currentIndex]

  return (
    <div className="fixed inset-0 z-50 bg-white dark:bg-gray-900 flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200 dark:border-gray-700 flex-shrink-0">
        <div className="flex items-center gap-3">
          <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Moderation Queue</h2>
          {!isLoading && (
            <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${COUNT_PILL}`}>
              {data.length} in queue
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          {/*
            Category filter. `color-scheme` is set on the control itself: the
            option list is drawn by the platform, not by us, so a themed <select>
            with a white UA popup is the one half a class cannot reach. This app
            declares no global color-scheme, so it is scoped here.
          */}
          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value)
              setCurrentIndex(0)
            }}
            className="text-sm border border-gray-300 rounded px-2 py-1 text-gray-700 focus:outline-none focus:ring-2 focus:ring-brand dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:focus:ring-brand-light dark:[color-scheme:dark]"
          >
            {/*
              'All' is a filter affordance, not a category: it has no row in
              moderation_reasons and must not acquire one. Everything after it
              is the vocabulary, in its own sort_order.
            */}
            <option value="">All</option>
            {reasons.map((reason) => (
              <option key={reason.key} value={reason.key}>
                {reason.label}
              </option>
            ))}
          </select>
          <button
            onClick={onClose}
            className="p-2 rounded-full text-gray-600 hover:text-gray-700 hover:bg-gray-100 transition-colors dark:text-gray-400 dark:hover:text-gray-200 dark:hover:bg-gray-800"
            aria-label="Close moderation queue"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto">
        {isLoading ? (
          <div className="flex items-center justify-center h-full text-sm text-gray-500 dark:text-gray-400">
            Loading queue...
          </div>
        ) : data.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-3 text-gray-500 dark:text-gray-400">
            {/*
              `green-400` was the light value too, and on white it is 1.86:1 —
              decoration pretending to be the empty state's only mark. Writing the
              dark counterpart meant fixing the light one: green-600 in light,
              green-400 in dark, the same shape as the gray scale's own rule.
            */}
            <svg xmlns="http://www.w3.org/2000/svg" className="h-10 w-10 text-green-600 dark:text-green-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <p className="text-sm font-medium">No flagged posts to review</p>
          </div>
        ) : item ? (
          <div className="px-4 py-4 space-y-4">
            {/* Navigation */}
            <div className="flex items-center justify-between text-sm text-gray-600 dark:text-gray-400">
              <button
                onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
                disabled={currentIndex === 0}
                className="px-3 py-1 rounded border border-gray-300 disabled:opacity-40 hover:bg-gray-50 transition-colors dark:border-gray-700 dark:hover:bg-gray-800"
                aria-label="Previous item"
              >
                ←
              </button>
              <span>{currentIndex + 1} of {data.length}</span>
              <button
                onClick={() => setCurrentIndex((prev) => Math.min(data.length - 1, prev + 1))}
                disabled={currentIndex === data.length - 1}
                className="px-3 py-1 rounded border border-gray-300 disabled:opacity-40 hover:bg-gray-50 transition-colors dark:border-gray-700 dark:hover:bg-gray-800"
                aria-label="Next item"
              >
                →
              </button>
            </div>

            {/* Content card */}
            <div className="border-l-4 border-red-500 pl-4 bg-red-50 dark:bg-red-500/10 rounded-r p-3">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xs font-medium bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300 px-1.5 py-0.5 rounded capitalize">
                  {item.content_type}
                </span>
                {item.title && <p className="font-semibold text-gray-900 dark:text-gray-100">{item.title}</p>}
              </div>
              <p className="text-sm text-gray-800 dark:text-gray-200">{item.body}</p>
              {/*
                gray-600, not gray-500: this line sits on the card's red tint
                rather than on white, where gray-500 measures 4.42:1 — under AA,
                and only on this one surface, which is why reading the number off
                the palette instead of the pixel would have passed it.
              */}
              <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">
                by {item.author_id.slice(0, 8)}... · {new Date(item.post_created_at).toLocaleDateString()}
              </p>
            </div>

            {/* Flag metadata */}
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`text-xs font-bold px-2 py-0.5 rounded ${
                item.priority === 'high' ? COUNT_PILL : NEUTRAL_PILL
              }`}>
                {item.priority === 'high' ? 'HIGH' : 'NORMAL'}
              </span>
              <span className="text-xs text-gray-600 dark:text-gray-400">
                {item.flag_count} flag{item.flag_count !== 1 ? 's' : ''}
              </span>
              {item.flag_categories.map((cat: FlagCategory) => (
                <span key={cat} className={`text-xs px-2 py-0.5 rounded capitalize ${NEUTRAL_PILL}`}>
                  {cat}
                </span>
              ))}
              <span className="text-xs text-gray-500 dark:text-gray-400 ml-auto">
                First flagged {new Date(item.first_flagged_at).toLocaleDateString()}
              </span>
            </div>
          </div>
        ) : null}
      </div>

      {/* Action bar — sticky bottom */}
      {!isLoading && data.length > 0 && (
        <div className="flex gap-2 p-4 border-t border-gray-200 dark:border-gray-700 flex-shrink-0">
          {/*
            Remove and Warn are filled in a colour that already carries on both
            page surfaces — red-600 and amber-400 are far enough from gray-900 to
            read as controls there, and their own labels are inside the fill, so
            the scheme does not reach them. Dismiss and Suspend are the two that
            borrowed the page's own neutrals and needed a dark pair.
          */}
          <button
            onClick={() => handleAction('remove')}
            disabled={modAction.isPending}
            className="flex-1 py-2 bg-red-600 text-white rounded text-sm font-medium hover:bg-red-700 disabled:opacity-50 transition-colors"
          >
            Remove
          </button>
          <button
            onClick={() => handleAction('dismiss')}
            disabled={modAction.isPending}
            className="flex-1 py-2 bg-gray-200 text-gray-700 rounded text-sm font-medium hover:bg-gray-300 disabled:opacity-50 transition-colors dark:bg-gray-700 dark:text-gray-100 dark:hover:bg-gray-600"
          >
            Dismiss
          </button>
          <button
            onClick={() => handleAction('warn')}
            disabled={modAction.isPending}
            className="flex-1 py-2 bg-amber-400 text-amber-900 rounded text-sm font-medium hover:bg-amber-500 disabled:opacity-50 transition-colors"
          >
            Warn
          </button>
          <button
            onClick={() => handleAction('suspend')}
            disabled={modAction.isPending}
            className="flex-1 py-2 border border-red-600 text-red-600 rounded text-sm font-medium hover:bg-red-50 disabled:opacity-50 transition-colors dark:border-red-500 dark:text-red-400 dark:hover:bg-red-500/10"
          >
            Suspend
          </button>
        </div>
      )}
    </div>
  )
}
