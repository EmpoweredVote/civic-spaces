import { tombstoneLine } from '../lib/tombstone'

/**
 * What a member reads where a post used to be — Phase 20-02, plan 3.
 *
 * 🔴 IT IS A MARKER, NOT AN ABSENCE, AND THAT IS THE WHOLE POINT. §8.4: "A
 * removed post is replaced in the feed by a visible marker naming who removed it
 * and why; its replies stay." A removal that looked identical to a post nobody
 * wrote would make the invitation card's promise — "Every removal is shown to
 * members, with the reason" — unverifiable by the people it was made to.
 *
 * 🔴 MEMBERS ONLY. A signed-out visitor never reaches this component: the three
 * public RPCs filter `is_deleted`, so a removed post is absent to them rather
 * than a marker carrying a moderator's name. `check:anon-read` 3f asserts it.
 *
 * ⛔ NOTHING HERE IS CLICKABLE. The body is gone and there is no thread to open;
 * an affordance would promise a destination that does not exist. The Appeal
 * belongs to the author, who gets it in their notification, not to every reader.
 */
export default function RemovalTombstone({
  removerName,
  reasonLabel,
  className = '',
}: {
  removerName: string | null | undefined
  reasonLabel: string | null | undefined
  className?: string
}) {
  return (
    <div
      className={`w-full rounded-xl border border-dashed border-gray-300 bg-gray-50 px-4 py-3 dark:border-gray-700 dark:bg-gray-800/50 ${className}`}
    >
      <p className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
        {/* 🔴 aria-hidden: the sentence beside it already says what happened, and a
            second announcement of "removed" is noise to a screen reader. */}
        <svg
          xmlns="http://www.w3.org/2000/svg"
          className="mt-0.5 h-4 w-4 flex-shrink-0 text-gray-500 dark:text-gray-400"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.75}
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z"
          />
        </svg>
        {/* 🔴 gray-700 on gray-50 and gray-300 on gray-800: both sides of the pair
            written together, never a dark: variant alone. The text carries meaning,
            so no opacity on the group — a declared 5.62:1 once painted 2.56:1. */}
        <span>{tombstoneLine(removerName, reasonLabel)}</span>
      </p>
    </div>
  )
}
