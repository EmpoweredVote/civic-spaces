/**
 * The dialog chrome shared by the nav rail's overlay panels — Friends and the
 * Member Directory.
 *
 * Those two were near-copies: the same `fixed inset-0` sheet, the same close
 * button, the same row, the same bare "Loading...". Near-copies drift, and the
 * drift is what members see — restyle one and the other reads as broken beside
 * it. The chrome lives here once so that cannot happen again.
 *
 * What it owns: the backdrop and its dismiss, the sheet/card responsive shape,
 * `role="dialog"`, Escape, the body scroll lock, where first focus lands, and
 * the branded header. What it does not own: anything about the list inside it.
 *
 * ⚠ There is NO focus trap. Escape, the backdrop and initial focus are here;
 * Tab can still reach the page behind. Adding one is a real change — it needs a
 * sentinel pair and a decision about where focus returns on close — and it is
 * not something to slip into a styling pass.
 */
import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'
import { motion, useReducedMotion } from 'motion/react'

interface PanelShellProps {
  title: string
  /** One line under the title. Give it a value in EVERY state: see below. */
  subtitle: ReactNode
  /** The panel's mark, in the teal disc. 20px (`h-5 w-5`) is the right size. */
  icon: ReactNode
  onClose: () => void
  /** Used on the close button and the backdrop, e.g. "Close friends list". */
  closeLabel: string
  /** Pinned under the header, above the scroll area — a search field, say. */
  toolbar?: ReactNode
  children: ReactNode
}

function CloseIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className="h-5 w-5"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
      aria-hidden="true"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
    </svg>
  )
}

export default function PanelShell({
  title,
  subtitle,
  icon,
  onClose,
  closeLabel,
  toolbar,
  children,
}: PanelShellProps) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const reduceMotion = useReducedMotion()
  const titleId = useId()

  // Escape closes, and the page behind does not scroll while this is open.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
    }
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50">
      {/* Backdrop — dismissable, which a full-bleed sheet has no room for. */}
      <motion.button
        type="button"
        aria-label={closeLabel}
        tabIndex={-1}
        onClick={onClose}
        initial={reduceMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.15 }}
        className="absolute inset-0 w-full cursor-default bg-gray-900/50 backdrop-blur-[2px] dark:bg-black/60"
      />

      {/* Bottom sheet below `sm`, centred card from `sm` up. */}
      <div className="absolute inset-0 flex items-end justify-center sm:items-center sm:p-6">
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          initial={reduceMotion ? false : { opacity: 0, y: 24, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: 'spring', stiffness: 380, damping: 32 }}
          className="relative flex max-h-[88vh] w-full flex-col overflow-hidden rounded-t-2xl border border-gray-200/70 bg-white shadow-2xl sm:max-w-md sm:rounded-2xl dark:border-white/[0.08] dark:bg-gray-900"
        >
          {/* Grab handle, sheet only. */}
          <div className="flex justify-center pt-2 sm:hidden" aria-hidden="true">
            <div className="h-1 w-10 rounded-full bg-gray-300 dark:bg-gray-700" />
          </div>

          {/* Header — the one teal band that tells you whose product this is. */}
          <div className="flex flex-shrink-0 items-center gap-3 border-b border-gray-200/80 bg-brand-muted px-4 py-3.5 dark:border-white/[0.07] dark:bg-white/[0.03]">
            <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-brand text-white dark:bg-brand-light dark:text-brand-hover">
              {icon}
            </span>
            <div className="min-w-0 flex-1">
              <h2
                id={titleId}
                className="text-base font-bold leading-tight text-gray-900 dark:text-gray-100"
              >
                {title}
              </h2>
              {/* 🔴 Render this in every state, loading and error included.
                  Dropping it while loading shrank the header, and the whole
                  panel jumped when the read came back. */}
              <p className="truncate text-xs text-gray-600 dark:text-gray-400">{subtitle}</p>
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              aria-label={closeLabel}
              className="flex-shrink-0 rounded-full p-1.5 text-gray-600 transition-colors hover:bg-white/70 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand dark:text-gray-400 dark:hover:bg-white/[0.08] dark:hover:text-gray-100 dark:focus-visible:ring-brand-light"
            >
              <CloseIcon />
            </button>
          </div>

          {toolbar && (
            <div className="flex-shrink-0 border-b border-gray-100 px-4 py-2.5 dark:border-white/[0.06]">
              {toolbar}
            </div>
          )}

          {/* `max(...)` not the bare inset: on a desktop browser the safe-area
              inset is 0, and the last row — or the Load more button — sat flush
              against the bottom edge of the sheet. */}
          <div className="flex-1 overflow-y-auto overscroll-contain px-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {children}
          </div>
        </motion.div>
      </div>
    </div>
  )
}
