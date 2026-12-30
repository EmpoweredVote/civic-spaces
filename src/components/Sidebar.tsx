import type { ReactNode } from 'react'
import type { useRepresentatives } from '../hooks/useRepresentatives'
import { filterRepsByTab } from '../types/representatives'
import { isCommunityTab } from '../lib/communityTabs'
import { RepresentativesWidget } from './widgets/RepresentativesWidget'

interface SidebarProps {
  repsData: ReturnType<typeof useRepresentatives>
  activeTab: string
  events?: ReactNode
  about?: ReactNode
  /** Explore's "What's new" card — passed only while the Explore view is showing. */
  whatsNew?: ReactNode
}

/**
 * "Showing content for {place} · Change". Without `onChange`, Change links to the
 * accounts app — address changes happen there, never here: this app does not geocode
 * or store a location (see CLAUDE.md, "Talking to the rest of the platform"). With it,
 * Change is a disclosure button instead: `PlaceStrip` uses that to open the
 * "look at another place" picker, which views a place without touching the address.
 */
export function LocationCard({
  label,
  onChange,
  expanded,
  compact,
}: {
  label: string
  onChange?: () => void
  expanded?: boolean
  /**
   * One line, for the tab bar: tighter padding, and the place name alone on screen.
   * "Showing content for Asheville, NC · Change" does not fit one line at the
   * sidebar's width, so the lead-in stays for screen readers and the tooltip.
   */
  compact?: boolean
}) {
  return (
    // The sidebar's width follows the space available, so the sentence wraps rather than
    // ellipsising the place name — the one part of it that matters. "Change" stays on
    // the first line, pinned right. Compact is one line, centred.
    <div
      title={compact ? `Showing content for ${label}` : undefined}
      className={`flex gap-2 rounded-xl border border-gray-200/60 dark:border-white/[0.06] bg-white dark:bg-gray-900 ${compact ? 'items-center px-3 py-2' : 'items-start px-4 py-3'} text-xs leading-snug`}
    >
      <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 flex-shrink-0 text-[#FF5740]" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 2a7 7 0 00-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 00-7-7zm0 9.5A2.5 2.5 0 1112 6.5a2.5 2.5 0 010 5z" />
      </svg>
      <p className={`min-w-0 flex-1 text-gray-600 dark:text-gray-400 ${compact ? 'truncate' : 'break-words'}`}>
        <span className={compact ? 'sr-only' : undefined}>Showing content for </span>
        <span className="font-semibold text-gray-900 dark:text-gray-100">{label}</span>
      </p>
      {onChange ? (
        <button
          type="button"
          onClick={onChange}
          aria-expanded={expanded}
          data-place-change=""
          className="flex-shrink-0 cursor-pointer rounded font-semibold text-brand dark:text-brand-light hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
        >
          Change
          <span className="sr-only"> place: look at another place</span>
        </button>
      ) : (
        <a
          href="https://app.empowered.vote/settings/location"
          target="_blank"
          rel="noopener noreferrer"
          className="flex-shrink-0 font-semibold text-brand dark:text-brand-light hover:underline"
        >
          Change
          <span className="sr-only"> your address (opens the Empowered Vote account settings in a new tab)</span>
        </a>
      )}
    </div>
  )
}

export function Sidebar({ repsData, activeTab, events, about, whatsNew }: SidebarProps) {
  // 🔴 Not on a community tab: the sidebar is about a PLACE — its representatives,
  // elections and meetings. A community has none of those.
  if (isCommunityTab(activeTab)) return null

  const filteredReps = filterRepsByTab(repsData.data ?? [], activeTab)
  const showReps = repsData.isLoading || filteredReps.length > 0
  const showNoRepsNudge =
    !repsData.isLoading && repsData.data !== undefined && repsData.data.length === 0

  return (
    <div className="flex flex-col gap-3">
      {events}


      {showReps && (
        <RepresentativesWidget
          reps={filteredReps}
          isLoading={repsData.isLoading}
        />
      )}

      {showNoRepsNudge && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40 px-3 py-2.5 text-xs text-amber-800 dark:text-amber-300">
          <p className="font-medium mb-0.5">No elected leaders found</p>
          <p>
            <a
              href="https://app.empowered.vote/settings/location"
              target="_blank"
              rel="noopener noreferrer"
              className="underline hover:text-amber-900 dark:hover:text-amber-200"
            >
              Set your location
            </a>{' '}
            to see representatives for your area.
          </p>
        </div>
      )}

      {about}
      {whatsNew}
    </div>
  )
}
