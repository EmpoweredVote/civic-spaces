import { useState } from 'react'
import { useModerationReasons } from '../hooks/useModerationReasons'

/**
 * The confirm step for a removal — Phase 20-02, plan 3.
 *
 * 🔴 THE REASON IS REQUIRED HERE BECAUSE IT IS REQUIRED IN THE DATABASE, not the
 * other way round. `action_log_removal_needs_a_reason` refuses a removal without
 * a key, and both removal functions refuse one that is retired or not a removal
 * reason. This picker is the courtesy; a caller that skipped it is refused.
 * §2.1 is why: "a prose field nobody was forced to fill is a blank row with a
 * timestamp, and no jury can read it."
 *
 * 🔴 IT SAYS WHAT HAPPENS NEXT, IN THE CONFIRM STEP AND NOT A TOOLTIP. The
 * invitation card promised the person would be told, with the reason, and could
 * appeal. A moderator who does not know that is true will write a reason they
 * would not have written — which is the whole mechanism §2's fourth consequence
 * depends on.
 *
 * 🔑 THE PICKER HONOURS `is_active`; the RESOLVER does not. Retiring a reason is
 * `is_active = false` and never a delete (§8.7), so an old entry keeps resolving
 * while the picker stops offering it. `useModerationReasons` is the active half.
 */
export default function RemovalReasonPrompt({
  what,
  onCancel,
  onConfirm,
  busy = false,
}: {
  /** What is being removed, for the sentence. e.g. "this post", "Grace Okonkwo 2". */
  what: string
  onCancel: () => void
  onConfirm: (reasonKey: string, reasonNote: string | null) => void
  busy?: boolean
}) {
  const { reasons, isLoading } = useModerationReasons('removal')
  const [reasonKey, setReasonKey] = useState('')
  const [note, setNote] = useState('')

  return (
    <div className="rounded-lg border border-gray-300 bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-800">
      <p className="text-sm text-gray-800 dark:text-gray-200">Remove {what}?</p>
      <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">
        They will be told it happened, with the reason you choose, and can appeal it to
        Empowered.vote. This community&rsquo;s members will see that it happened and why.
      </p>

      <label className="mt-3 block text-xs font-medium text-gray-700 dark:text-gray-300">
        Reason
        <select
          value={reasonKey}
          onChange={(e) => setReasonKey(e.target.value)}
          // The option list is drawn by the platform, not by us, so a themed
          // <select> with a white UA popup is the one half a class cannot reach.
          style={{ colorScheme: 'light dark' }}
          className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
        >
          <option value="">{isLoading ? 'Loading…' : 'Choose a reason'}</option>
          {reasons.map((r) => (
            <option key={r.key} value={r.key}>
              {r.label}
            </option>
          ))}
        </select>
      </label>

      <label className="mt-2 block text-xs font-medium text-gray-700 dark:text-gray-300">
        Note (optional)
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
        />
      </label>

      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          // 🔴 NOT `disabled:opacity-50` ON TEXT. A declared 5.62:1 painted at
          //    2.56:1 that way; the disabled state gets its own colour pair.
          disabled={!reasonKey || busy}
          onClick={() => onConfirm(reasonKey, note.trim() || null)}
          className={
            !reasonKey || busy
              ? 'rounded-md border border-gray-300 bg-gray-100 px-2.5 py-1 text-xs font-semibold text-gray-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400'
              : 'rounded-md bg-brand-btn px-2.5 py-1 text-xs font-semibold text-white hover:bg-brand-hover'
          }
        >
          {busy ? 'Removing…' : 'Remove'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-md border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
        >
          Cancel
        </button>
      </div>
    </div>
  )
}
