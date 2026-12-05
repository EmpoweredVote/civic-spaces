import { useId } from 'react'
import { FOCUS } from './explore/exploreUi'

/**
 * Pieces shared by the signed-out homepage (WelcomeScreenV2.tsx): its SVG
 * icons, the icon tile, and the "How … works" popup. The original layout that
 * lived here was removed on 2026-12-02 when version 2 became the only one.
 */

// ── Icons. SVG only — 🔴 never an emoji as a UI icon. ─────────────────────────

export function Svg({ className = 'h-5 w-5', children }: { className?: string; children: React.ReactNode }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  )
}

export const SpeechIcon = ({ className }: { className?: string }) => (
  <Svg className={className}>
    <path d="M7.5 19.5 4 20.5l1-3.4A8 8 0 1 1 7.5 19.5z" />
  </Svg>
)
export const CheckIcon = ({ className = 'h-4 w-4' }: { className?: string }) => (
  <Svg className={className}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </Svg>
)
export const PersonIcon = () => (
  <Svg className="h-4 w-4">
    <circle cx="12" cy="8" r="3.5" />
    <path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" />
  </Svg>
)
export const CivicIcon = () => (
  <Svg className="h-4 w-4">
    <path d="M3 9.5 12 4l9 5.5M5 10v8m4.67-8v8m4.66-8v8M19 10v8M3.5 20.5h17" />
  </Svg>
)
export const GlobeIcon = ({ className }: { className?: string }) => (
  <Svg className={className}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M3.5 12h17M12 3.5c2.3 2.4 3.4 5.2 3.4 8.5s-1.1 6.1-3.4 8.5c-2.3-2.4-3.4-5.2-3.4-8.5s1.1-6.1 3.4-8.5z" />
  </Svg>
)
export const ShieldIcon = ({ className }: { className?: string }) => (
  <Svg className={className}>
    <path d="M12 3l7 2.8v5.4c0 4.3-2.9 8.1-7 9.3-4.1-1.2-7-5-7-9.3V5.8L12 3z" />
    <path d="m9 12 2 2 4-4" />
  </Svg>
)

export type Tone = 'teal' | 'coral'

export function IconTile({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span
      className={`flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-xl ${
        tone === 'coral'
          ? 'bg-brand-coral/10 text-brand-coral-text dark:bg-brand-coral/15 dark:text-brand-coral'
          : 'bg-brand-muted text-brand dark:bg-brand/20 dark:text-brand-light'
      }`}
    >
      {children}
    </span>
  )
}

/** What a card's "How … works" popup says. */
export interface InfoContent {
  eyebrow: string
  title: string
  lead: string
  points: string[]
  /** An optional real destination, rendered as the primary button. */
  action?: { label: string; href: string }
}

/**
 * The "How … works" popup — the same native <dialog> Explore's Coming-up and
 * What's-new details use (ExploreActivities.tsx), so Escape, focus trapping and
 * a click on the backdrop all close it the way they do there.
 */
export function InfoDialog({
  dialogRef,
  icon,
  tone,
  content,
}: {
  dialogRef: React.RefObject<HTMLDialogElement | null>
  icon: React.ReactNode
  tone: Tone
  content: InfoContent
}) {
  const id = useId()
  const close = () => dialogRef.current?.close()
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={`${id}-t`}
      onClick={(e) => e.target === e.currentTarget && close()}
      className="m-auto w-[min(44rem,calc(100vw-2rem))] max-h-[90vh] text-left overflow-y-auto rounded-2xl border border-gray-200/60 bg-gray-50 p-0 shadow-2xl backdrop:bg-black/50 dark:border-white/[0.08] dark:bg-gray-950"
    >
      <div className="relative px-6 py-7 sm:px-10 sm:py-10">
        <button
          type="button"
          onClick={close}
          aria-label="Close"
          className={`absolute right-5 top-5 flex h-12 w-12 cursor-pointer items-center justify-center rounded-xl border border-gray-200 bg-white text-gray-700 shadow-sm hover:bg-gray-50 dark:border-white/10 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800 ${FOCUS}`}
        >
          <Svg>
            <path d="M6 18 18 6M6 6l12 12" />
          </Svg>
        </button>

        <IconTile tone={tone}>{icon}</IconTile>
        <p className="mt-5 text-xs font-bold uppercase tracking-[0.14em] text-brand dark:text-brand-light">
          {content.eyebrow}
        </p>
        <h2
          id={`${id}-t`}
          className="mt-2 pr-14 text-3xl font-medium leading-[1.1] tracking-tight text-gray-900 sm:text-4xl dark:text-gray-100"
        >
          {content.title}
        </h2>
        <p className="mt-3 text-base leading-relaxed text-gray-600 sm:text-lg dark:text-gray-400">{content.lead}</p>

        <ul className="mt-6 flex flex-col gap-3 rounded-2xl bg-gray-100 px-5 py-5 sm:px-6 dark:bg-white/[0.04]">
          {content.points.map((point) => (
            <li key={point} className="flex items-start gap-3 text-sm leading-relaxed text-gray-800 sm:text-base dark:text-gray-200">
              <span className="mt-0.5 flex-shrink-0 text-brand dark:text-brand-light">
                <CheckIcon />
              </span>
              {point}
            </li>
          ))}
        </ul>

        <div className="mt-7 flex flex-wrap items-center gap-3">
          {content.action && (
            <a
              href={content.action.href}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex items-center justify-center rounded-xl bg-brand-yellow px-5 py-3 text-base font-bold text-gray-900 shadow-[0_4px_0_rgb(0_0_0_/_0.12)] ring-1 ring-gray-900/25 hover:bg-brand-yellow-hover motion-safe:transition-colors dark:shadow-[0_4px_0_rgb(0_0_0_/_0.45)] dark:ring-0 ${FOCUS}`}
            >
              {content.action.label}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          )}
          <button
            type="button"
            onClick={close}
            className={`inline-flex cursor-pointer items-center rounded-xl border border-gray-300 bg-white px-5 py-3 text-base font-bold text-gray-900 hover:bg-gray-50 dark:border-white/15 dark:bg-gray-900 dark:text-gray-100 dark:hover:bg-gray-800 ${FOCUS}`}
          >
            Got it
          </button>
        </div>
      </div>
    </dialog>
  )
}
