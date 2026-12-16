/**
 * The Member Directory panel, opened from the nav rail (AppShell
 * `activePanel === 'directory'`).
 *
 * 🔴 AppShell gates this on the session AND on the member's OWN slices, because
 * it reads civic_spaces.slice_members — who lives in which jurisdiction. None
 * of the styling here touches that; see the comment at its mount site.
 *
 * The chrome is `PanelShell` and the rows are `panelParts`, both shared with
 * the Friends panel. Before this, the two were near-copies — same sheet, same
 * close button, same row, same bare "Loading..." — and restyling one left the
 * other reading as broken beside it.
 *
 * Split in two on purpose: `DirectoryPanel` is presentational and takes its
 * data as props, so `/panel-harness.html` can mount it on mock profiles for the
 * light/dark x desktop/mobile check. The default export is the wired one.
 */
import { useState } from 'react'
import { useLocation } from 'wouter'
import { useMemberDirectory } from '../hooks/useMemberDirectory'
import { MIN_SEARCH_LENGTH, useMemberSearch } from '../hooks/useMemberSearch'
import PanelShell from './PanelShell'
import {
  MemberListSkeleton,
  MemberRow,
  PANEL_INPUT,
  PanelEmpty,
  PanelError,
} from './panelParts'
import type { MemberProfile } from '../hooks/useMemberDirectory'

function DirectoryIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.5}
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 21a9 9 0 100-18 9 9 0 000 18zm0 0a8.949 8.949 0 004.951-1.488A3.987 3.987 0 0013 16h-2a3.987 3.987 0 00-3.951 3.512A8.949 8.949 0 0012 21zm3-11a3 3 0 11-6 0 3 3 0 016 0z"
      />
    </svg>
  )
}

interface DirectoryPanelProps {
  /** For the header line, e.g. "City". Null while no slice is resolved. */
  sliceLabel: string | null
  members: MemberProfile[]
  isLoading: boolean
  error: Error | null
  /** What is in the box right now. Drives the input and search mode. */
  searchTerm: string
  /**
   * The term `members` actually describes, from `useMemberSearch`. While the
   * debounce is settling this trails `searchTerm`, and every message about the
   * results has to use THIS one — see `resultsAreCurrent` below.
   */
  settledTerm: string
  onSearchTermChange: (term: string) => void
  crossSlice: boolean
  onCrossSliceChange: (value: boolean) => void
  isSearching: boolean
  searchError: Error | null
  hasNextPage: boolean
  isFetchingNextPage: boolean
  onLoadMore: () => void
  onClose: () => void
  onSelect: (userId: string) => void
}

export function DirectoryPanel({
  sliceLabel,
  members,
  isLoading,
  error,
  searchTerm,
  settledTerm,
  onSearchTermChange,
  crossSlice,
  onCrossSliceChange,
  isSearching,
  searchError,
  hasNextPage,
  isFetchingNextPage,
  onLoadMore,
  onClose,
  onSelect,
}: DirectoryPanelProps) {
  const typed = searchTerm.trim()
  const showingSearch = typed.length >= MIN_SEARCH_LENGTH

  /**
   * 🔴 The gate on rendering ANY search result. React Query is idle during the
   * debounce window — `isSearching` is false and `members` is the previous
   * term's list — so without this the panel would show results for a term the
   * member has already typed over, and say so by name in the empty state. Hold
   * the skeleton until the list and the box agree.
   */
  const resultsAreCurrent = settledTerm === typed
  const busy = showingSearch ? isSearching || !resultsAreCurrent : isLoading
  const failed = showingSearch ? searchError : error

  const subtitle = failed
    ? 'Could not be loaded'
    : busy
      ? showingSearch
        ? 'Searching…'
        : 'Loading members…'
      : showingSearch
        ? `${members.length}${members.length === 50 ? '+' : ''} ${members.length === 1 ? 'result' : 'results'}` +
          (crossSlice ? ' · everywhere' : sliceLabel ? ` in ${sliceLabel}` : '')
        : `${members.length}${hasNextPage ? '+' : ''} ${members.length === 1 ? 'member' : 'members'}` +
          (sliceLabel ? ` in your ${sliceLabel} slice` : '')

  const toolbar = (
    <div className="space-y-2">
      <input
        type="search"
        value={searchTerm}
        onChange={(e) => onSearchTermChange(e.target.value)}
        placeholder="Search members by name"
        aria-label="Search members by name"
        className={PANEL_INPUT}
      />
      {/* A scope switch, not a checkbox buried under a field. It changes WHICH
          people the panel can see, which is worth being able to read at a
          glance. */}
      <div className="flex items-center gap-1 rounded-lg bg-gray-100 p-0.5 dark:bg-gray-800">
        {[
          { value: false, label: sliceLabel ? `Your ${sliceLabel}` : 'Your slice' },
          { value: true, label: 'Everywhere' },
        ].map((opt) => (
          <button
            key={String(opt.value)}
            type="button"
            onClick={() => onCrossSliceChange(opt.value)}
            aria-pressed={crossSlice === opt.value}
            /* 🔴 The selected tab keeps NEUTRAL text and signals with the
               raised surface, never by colouring the label. */
            className={`flex-1 rounded-md px-2 py-1 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand dark:focus-visible:ring-brand-light ${
              crossSlice === opt.value
                ? 'bg-white text-gray-900 shadow-sm dark:bg-gray-700 dark:text-gray-100'
                : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  )

  return (
    <PanelShell
      title="Member Directory"
      subtitle={subtitle}
      icon={<DirectoryIcon />}
      onClose={onClose}
      closeLabel="Close member directory"
      toolbar={toolbar}
    >
      {failed ? (
        <PanelError
          title={showingSearch ? 'That search could not be run' : 'The directory could not be loaded'}
        />
      ) : busy ? (
        <MemberListSkeleton rows={8} />
      ) : members.length === 0 ? (
        showingSearch ? (
          <PanelEmpty
            icon={<DirectoryIcon className="h-8 w-8" />}
            title="No one by that name"
            body={
              crossSlice
                ? `Nobody on Civic Spaces matches “${settledTerm}”.`
                : `Nobody in this slice matches “${settledTerm}”. Try searching everywhere.`
            }
          />
        ) : (
          <PanelEmpty
            icon={<DirectoryIcon className="h-8 w-8" />}
            title="No members here yet"
            body="This slice has nobody in it to show. You are early — that is not a bad place to be."
          />
        )
      ) : (
        <div className="py-3">
          <div className="flex flex-col gap-0.5 px-2">
            {members.map((m) => (
              <MemberRow key={m.user_id} profile={m} onSelect={onSelect} />
            ))}
          </div>
          {/* Search is capped at 50 by the hook and does not page. Saying so
              beats a list that silently stops. */}
          {showingSearch && members.length === 50 && (
            <p className="px-4 pt-3 text-center text-xs text-gray-600 dark:text-gray-400">
              Showing the first 50 matches. Narrow the name to see fewer.
            </p>
          )}
          {!showingSearch && hasNextPage && (
            <div className="flex justify-center px-2 pt-3">
              <button
                type="button"
                onClick={onLoadMore}
                disabled={isFetchingNextPage}
                className="rounded-lg border border-gray-300 px-4 py-1.5 text-xs font-semibold text-gray-700 transition-colors hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-800 dark:focus-visible:ring-brand-light"
              >
                {isFetchingNextPage ? 'Loading…' : 'Load more'}
              </button>
            </div>
          )}
        </div>
      )}
    </PanelShell>
  )
}

/* ---------------------------------------------------------------- wired -- */

interface MemberDirectoryProps {
  sliceId: string | null
  /** The active tab's label, e.g. "City". Shown in the header and the scope switch. */
  sliceLabel?: string | null
  onClose: () => void
}

export default function MemberDirectory({
  sliceId,
  sliceLabel = null,
  onClose,
}: MemberDirectoryProps) {
  const [searchTerm, setSearchTerm] = useState('')
  const [crossSlice, setCrossSlice] = useState(false)
  const [, navigate] = useLocation()

  const directory = useMemberDirectory(sliceId)
  const search = useMemberSearch(searchTerm, crossSlice, sliceId)

  const showingSearch = searchTerm.trim().length >= MIN_SEARCH_LENGTH
  const listed = directory.data?.pages.flatMap((page) => page.members) ?? []

  return (
    <DirectoryPanel
      sliceLabel={sliceLabel}
      members={showingSearch ? (search.data ?? []) : listed}
      isLoading={directory.isLoading}
      error={directory.error}
      searchTerm={searchTerm}
      settledTerm={search.settledTerm}
      onSearchTermChange={setSearchTerm}
      crossSlice={crossSlice}
      onCrossSliceChange={setCrossSlice}
      isSearching={search.isLoading}
      searchError={search.error}
      hasNextPage={!!directory.hasNextPage}
      isFetchingNextPage={directory.isFetchingNextPage}
      onLoadMore={() => directory.fetchNextPage()}
      onClose={onClose}
      onSelect={(userId) => {
        navigate('/profile/' + userId)
        onClose()
      }}
    />
  )
}
