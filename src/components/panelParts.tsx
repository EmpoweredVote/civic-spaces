/**
 * The pieces the Friends panel and the Member Directory both draw: a member
 * row, a list skeleton, a failed-read notice, and the one filled button.
 *
 * These were duplicated between the two panels before — including the
 * `bg-gray-300` avatar fallback and the bare "Loading..." — which is how the
 * two drifted apart in the first place.
 */
import Skeleton, { SkeletonTheme } from 'react-loading-skeleton'
import 'react-loading-skeleton/dist/skeleton.css'
import { useIsDarkMode } from '../hooks/useIsDarkMode'
import EmpoweredBadge from './EmpoweredBadge'
import MemberAvatar from './MemberAvatar'
import type { AvatarProfile } from './MemberAvatar'

/**
 * The one filled control in either panel, in both schemes. Size and padding are
 * the caller's; this is colour, focus and transition only.
 *
 * 🔴 `brand-btn` (#005366) is the LIGHT-mode button. In dark mode the brand
 * primary is `brand-light` (#59B0C4) — see the token comments in index.css —
 * and #003E4D on it is 4.71:1. Painting #005366 on gray-900 instead gives a
 * button barely distinguishable from the card it sits on.
 */
export const FILLED_BUTTON =
  'rounded-lg font-semibold bg-brand-btn text-white transition hover:bg-brand-hover disabled:opacity-50 ' +
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-white ' +
  'dark:bg-brand-light dark:text-brand-hover dark:hover:brightness-110 dark:focus-visible:ring-brand-light dark:focus-visible:ring-offset-gray-900'

/**
 * The bottom sheet's surface, in both schemes.
 *
 * 🔴 `react-modal-sheet` hardcodes `backgroundColor: '#fff'` as an INLINE style on
 * its container, and this app ships no override — so a sheet is a white slab in
 * dark mode however carefully its contents are themed. An inline style outranks a
 * normal class, which is why these carry the importance modifier; measured, not
 * assumed (the painted pixel reads gray-900 while `element.style` still says white).
 *
 * Every `Sheet.Container` in this app takes this. There are two — FlagModal and
 * NotificationBell's mobile sheet — and they had the same defect for the same
 * reason, which is why it is a constant rather than a string copied twice.
 */
export const SHEET_CONTAINER = 'bg-white! dark:bg-gray-900!'

/** The panel's text input, in both schemes. */
export const PANEL_INPUT =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-900 placeholder-gray-500 ' +
  'focus:border-transparent focus:outline-none focus:ring-2 focus:ring-brand ' +
  'dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 dark:placeholder-gray-400 dark:focus:ring-brand-light'

function ChevronIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className="h-4 w-4 flex-shrink-0 -translate-x-1 text-gray-400 opacity-0 transition group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100 dark:text-gray-500"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
      aria-hidden="true"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
    </svg>
  )
}

/** One tappable member. `ring` marks someone the viewer is already friends with. */
export function MemberRow({
  profile,
  onSelect,
  ring = false,
}: {
  profile: AvatarProfile
  onSelect: (userId: string) => void
  ring?: boolean
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(profile.user_id)}
      className="group flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-brand-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-brand dark:hover:bg-white/[0.04] dark:focus-visible:ring-brand-light"
    >
      <MemberAvatar profile={profile} ring={ring} />
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        <span className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">
          {profile.display_name}
        </span>
        {profile.tier === 'empowered' && <EmpoweredBadge />}
      </span>
      <ChevronIcon />
    </button>
  )
}

/** Matches FeedSkeleton's theme — this app has two loading styles, not three. */
export function MemberListSkeleton({ rows = 6 }: { rows?: number }) {
  const isDark = useIsDarkMode()
  return (
    <SkeletonTheme
      baseColor={isDark ? '#374151' : '#f3f4f6'}
      highlightColor={isDark ? '#4b5563' : '#e5e7eb'}
    >
      <div className="flex flex-col gap-1 px-2 py-2">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 px-2 py-2">
            <Skeleton circle width={40} height={40} />
            <div className="flex-1">
              <Skeleton width={`${55 - (i % 6) * 5}%`} height={14} />
            </div>
          </div>
        ))}
      </div>
    </SkeletonTheme>
  )
}

/**
 * A failed read says so and stops. It never falls back to an empty list —
 * "there is nobody here" and "we could not ask" are different sentences, and
 * both panels used to render the first one for the second.
 */
export function PanelError({ title }: { title: string }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-coral/10 dark:bg-brand-coral/15">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          className="h-6 w-6 text-brand-coral-text dark:text-brand-coral"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.75}
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 9v3.75m0 3.75h.008v.008H12v-.008zM21 12a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
      </div>
      <p className="mt-3 text-sm font-semibold text-gray-900 dark:text-gray-100">{title}</p>
      <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
        Close this and open it again in a moment.
      </p>
    </div>
  )
}

/** An empty list with an icon, a sentence, and sometimes something to do. */
export function PanelEmpty({
  icon,
  title,
  body,
  action,
}: {
  icon: React.ReactNode
  title: string
  body: string
  action?: React.ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-muted dark:bg-white/[0.06]">
        <span className="text-brand dark:text-brand-light">{icon}</span>
      </div>
      <p className="mt-4 text-base font-semibold text-gray-900 dark:text-gray-100">{title}</p>
      <p className="mt-1 max-w-[18rem] text-sm text-gray-600 dark:text-gray-400">{body}</p>
      {action}
    </div>
  )
}
