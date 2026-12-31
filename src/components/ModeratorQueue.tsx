import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { useModQueue, useModAction } from '../hooks/useModQueue'
import { useModerationReasons } from '../hooks/useModerationReasons'
import { useDecideAppeal } from '../hooks/useAppeal'
import { useAppealEvidence } from '../hooks/useAppealEvidence'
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
  const decide = useDecideAppeal()
  const [decisionNote, setDecisionNote] = useState('')
  const evidence = useAppealEvidence()
  /**
   * WHICH appeal the words on screen belong to.
   *
   * 🔴 The mutation holds the last answer it got, so without this the evidence
   *    block would still be on screen after Next item — the removed post of one
   *    appeal shown under another appellant's statement. Compared against the
   *    CURRENT item every render, which also means coming back to an appeal
   *    already read costs no second read and writes no second trail row.
   */
  const [readAppealId, setReadAppealId] = useState<string | null>(null)
  /**
   * Which appeal the evidence block has already taken focus for.
   *
   * 🔴 PRESSING THE CONTROL UNMOUNTS IT, so the browser drops focus to
   *    <body>: a keyboard or screen-reader moderator presses “Read the
   *    removed post”, hears nothing, and has to tab from the top of a
   *    full-screen modal to reach the evidence they just logged a trail row
   *    to obtain. The block takes focus once per appeal instead.
   *
   * ⚠ A latch, not a bare `ref={(el) => el?.focus()}`. An inline callback ref
   *   re-runs on every render, so the block would steal focus back from
   *   whatever the moderator moved to next — including the decision note they
   *   are typing into.
   */
  const focusedFor = useRef<string | null>(null)

  function handleAction(action: ModAction) {
    const item = data[currentIndex]
    if (!item) return
    // 🔴 mod_action TAKES 'post' | 'reply'. An appeal item's content_type is
    //    'user', and the four flag actions are not offered on one -- see the
    //    action bar, which renders the appeal's own controls instead.
    if (item.item_type !== 'flag') return
    modAction.mutate(
      {
        p_action: action,
        p_content_id: item.content_id,
        p_content_type: item.content_type === 'reply' ? 'reply' : 'post',
        p_user_id: item.author_id,
      },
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

            {/* 🔴 WHERE THIS CAME FROM. C7, measured: get_mod_queue joins flags to
                content with NO slice scoping, so a flagged post inside a private
                community already surfaced its body here -- with nothing saying
                whose space it was. Chris's tier split puts flags with platform
                moderators on purpose, so the answer is to LABEL it and LOG the
                read (the server does that), not to restrict the queue.
                ⚠ The NAME IS A ROW VALUE and arrives from the query. Never a
                  literal in src/ -- guard 92. */}
            {item.community_name && (
              <p className="text-xs text-gray-600 dark:text-gray-400">
                In {item.community_name} · a private community
              </p>
            )}

            {/* Content card */}
            <div className="border-l-4 border-red-500 pl-4 bg-red-50 dark:bg-red-500/10 rounded-r p-3">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xs font-medium bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300 px-1.5 py-0.5 rounded capitalize">
                  {item.item_type === 'appeal' ? 'appeal' : item.content_type}
                </span>
                {item.title && <p className="font-semibold text-gray-900 dark:text-gray-100">{item.title}</p>}
              </div>
              {/* 🔴 AN APPEAL CARRIES NO BODY, AND MUST NOT. The post was removed;
                  re-serving its words to every moderator who opens the queue would
                  undo the removal. What an appeal needs read is the REASON it was
                  filed under and the appellant's own case. */}
              {item.item_type === 'appeal' ? (
                <>
                  <p className="text-sm text-gray-800 dark:text-gray-200">
                    {item.appellant_name ?? 'A member'} is appealing a removal
                    {item.reason_label ? ` filed under ${item.reason_label}` : ''}.
                  </p>
                  {item.appeal_statement && (
                    <p className="mt-1.5 text-sm italic text-gray-700 dark:text-gray-300">
                      &ldquo;{item.appeal_statement}&rdquo;
                    </p>
                  )}
                  {/* 🔴 THE EVIDENCE, AND ONLY ON A POST REMOVAL. An appeal
                      against a MEMBER removal has no post to read, so there is
                      nothing here and no control offered — shoot:mod asserts
                      both halves, on both kinds of appeal.
                      🔴 ONE PRESS, ONE READ. appeal_read_post writes a trail row
                      every call and the community is told in its History, so the
                      words arrive when a moderator asks for them and at no other
                      moment: no effect, no auto-open, and the hook is a mutation
                      rather than a query for exactly this reason. */}
                  {item.content_type === 'post' && item.appeal_id && (
                    <div className="mt-3 border-t border-gray-200 pt-3 dark:border-gray-700">
                      {readAppealId === item.appeal_id && evidence.data ? (
                        /* 🔑 NEUTRAL, NOT THE CARD'S RED TINT, and not the
                           appellant's italics: the red says a verdict this
                           moderator has not reached, and the italics would blur
                           the evidence into the argument about it. */
                        <div
                          data-testid="appeal-evidence"
                          tabIndex={-1}
                          aria-live="polite"
                          ref={(el) => {
                            if (el && focusedFor.current !== item.appeal_id) {
                              focusedFor.current = item.appeal_id ?? null
                              el.focus()
                            }
                          }}
                          className="rounded border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-800"
                        >
                          <p className="text-xs font-semibold uppercase tracking-wide text-gray-600 dark:text-gray-300">
                            The removed post
                          </p>
                          {evidence.data.title && (
                            <p className="mt-1 text-sm font-semibold text-gray-900 dark:text-gray-100">
                              {evidence.data.title}
                            </p>
                          )}
                          <p className="mt-1 whitespace-pre-wrap text-sm text-gray-800 dark:text-gray-200">
                            {evidence.data.body}
                          </p>
                        </div>
                      ) : (
                        <button
                          type="button"
                          data-testid="appeal-read"
                          disabled={evidence.isPending}
                          onClick={() => {
                            const id = item.appeal_id
                            if (!id) return
                            evidence.mutate(id, {
                              onSuccess: (row) => {
                                if (row) {
                                  setReadAppealId(id)
                                } else {
                                  // A real answer: the row is gone from the table.
                                  toast.error('That post is no longer in the record.')
                                }
                              },
                              onError: (e) => toast.error(e.message || 'Could not read the removed post.'),
                            })
                          }}
                          className="rounded border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-40 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800"
                        >
                          {evidence.isPending ? 'Reading…' : 'Read the removed post'}
                        </button>
                      )}
                      {/* ⚠ ONE SENTENCE, BOTH STATES. Present tense is true
                          before the press and after it, so the card never has to
                          change its tense — and a moderator is told what pressing
                          costs BEFORE they press, which is the whole difference
                          between a logged read and a read somebody was tricked
                          into. */}
                      <p
                        data-testid="appeal-read-note"
                        className="mt-1.5 text-xs text-gray-600 dark:text-gray-400"
                      >
                        This read is recorded in the community&rsquo;s History.
                      </p>
                    </div>
                  )}
                </>
              ) : (
                <p className="text-sm text-gray-800 dark:text-gray-200">{item.body}</p>
              )}
              {/*
                gray-600, not gray-500: this line sits on the card's red tint
                rather than on white, where gray-500 measures 4.42:1 — under AA,
                and only on this one surface, which is why reading the number off
                the palette instead of the pixel would have passed it.
              */}
              {/* ⚠ An appeal already names its appellant in the sentence above;
                  repeating an id prefix beside it says nothing and looks like a
                  second person. */}
              {item.item_type === 'flag' && (
                <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">
                  by {item.author_id.slice(0, 8)}... · {new Date(item.post_created_at).toLocaleDateString()}
                </p>
              )}
            </div>

            {/* 🔴 FLAG METADATA, FOR A FLAG. Rendered on an appeal it reads
                "NORMAL · 0 flags · First flagged <today>" about something nobody
                flagged -- three true-looking statements, all of them about the
                wrong kind of item. Seen in the harness shot, not in a test. */}
            {item.item_type === 'flag' && (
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
            )}

            {/* An appeal's own metadata: when it was filed, and nothing that
                pretends it was flagged. */}
            {item.item_type === 'appeal' && (
              <p className="text-xs text-gray-600 dark:text-gray-400">
                Appealed {new Date(item.first_flagged_at).toLocaleDateString()}
              </p>
            )}
          </div>
        ) : null}
      </div>

      {/* 🔴 AN APPEAL IS NOT A FLAG AND TAKES NEITHER OF THE FOUR FLAG ACTIONS.
          Its own two are Uphold and Reject, and BOTH REQUIRE A NOTE -- the same
          rule a removal follows, pointed upward. §2's fourth consequence only
          holds if the most powerful act is the most legible one. */}
      {!isLoading && item?.item_type === 'appeal' && item.appeal_id && (
        <div className="p-4 border-t border-gray-200 dark:border-gray-700 flex-shrink-0 space-y-2">
          <label className="block text-xs font-medium text-gray-700 dark:text-gray-300">
            Why (both sides are told this)
            <textarea
              value={decisionNote}
              onChange={(e) => setDecisionNote(e.target.value)}
              rows={2}
              className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
            />
          </label>
          {/* 🔴 THE CONSEQUENCE IS IN THE CONTROL, not a tooltip: upholding
              reinstates, restores the post, AND TELLS THE MODERATOR they were
              overruled. A platform moderator who does not know that is true will
              write a note they would not have written. */}
          <p className="text-xs text-gray-600 dark:text-gray-400">
            Upholding reinstates the member or restores the post, and tells the community&rsquo;s
            moderator they were overruled and why. Both appear in that community&rsquo;s history.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={!decisionNote.trim() || decide.uphold.isPending}
              onClick={() =>
                decide.uphold.mutate(
                  { appealId: item.appeal_id!, note: decisionNote.trim() },
                  {
                    onError: (e) => toast.error(e.message || 'That did not go through.'),
                    onSuccess: () => {
                      setDecisionNote('')
                      toast.success('Appeal upheld. The removal has been reversed.')
                    },
                  },
                )
              }
              className={
                !decisionNote.trim() || decide.uphold.isPending
                  ? 'flex-1 rounded border border-gray-300 bg-gray-100 py-2 text-sm font-medium text-gray-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400'
                  : 'flex-1 rounded bg-brand-btn py-2 text-sm font-medium text-white hover:bg-brand-hover'
              }
            >
              Uphold
            </button>
            <button
              type="button"
              disabled={!decisionNote.trim() || decide.reject.isPending}
              onClick={() =>
                decide.reject.mutate(
                  { appealId: item.appeal_id!, note: decisionNote.trim() },
                  {
                    onError: (e) => toast.error(e.message || 'That did not go through.'),
                    onSuccess: () => {
                      setDecisionNote('')
                      toast.success('Appeal rejected. The removal stands.')
                    },
                  },
                )
              }
              className={
                !decisionNote.trim() || decide.reject.isPending
                  ? 'flex-1 rounded border border-gray-300 bg-gray-100 py-2 text-sm font-medium text-gray-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400'
                  : 'flex-1 rounded border border-gray-400 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800'
              }
            >
              Reject
            </button>
          </div>
        </div>
      )}

      {/* Action bar — sticky bottom */}
      {!isLoading && data.length > 0 && item?.item_type === 'flag' && (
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
