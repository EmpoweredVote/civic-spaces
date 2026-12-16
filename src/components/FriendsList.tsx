/**
 * The Friends panel, opened from the nav rail (AppShell `activePanel === 'friends'`).
 *
 * The chrome is `PanelShell` and the rows are `panelParts`, both shared with
 * MemberDirectory — the two were near-copies, which is how they drifted.
 *
 * Split in two on purpose: `FriendsPanel` is presentational and takes its data
 * as props, so `/panel-harness.html` can mount it on mock profiles for the
 * light/dark x desktop/mobile check. The default export is the wired one.
 */
import { useMemo, useState } from 'react'
import { useLocation } from 'wouter'
import { useFriendsList } from '../hooks/useFriends'
import { useAcceptFriendRequest, useRemoveFriend } from '../hooks/useFriendship'
import EmpoweredBadge from './EmpoweredBadge'
import MemberAvatar from './MemberAvatar'
import PanelShell from './PanelShell'
import {
  FILLED_BUTTON,
  MemberListSkeleton,
  MemberRow,
  PANEL_INPUT,
  PanelEmpty,
  PanelError,
} from './panelParts'
import type { FriendProfile } from '../hooks/useFriends'

/** Above this many friends the list stops being scannable, so a filter appears. */
const FILTER_THRESHOLD = 6

interface FriendsPanelProps {
  friends: FriendProfile[]
  pendingReceived: FriendProfile[]
  isLoading: boolean
  error: Error | null
  onClose: () => void
  onSelect: (userId: string) => void
  onAccept: (userId: string) => void
  onDecline: (userId: string) => void
  /** Disables both request buttons while a mutation is in flight. */
  isMutating?: boolean
  /** Shown as the empty state's action. Omitted in the harness. */
  onOpenDirectory?: () => void
}

export function PeopleIcon({ className = 'h-5 w-5' }: { className?: string }) {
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
        d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z"
      />
    </svg>
  )
}

function RequestRow({
  profile,
  onSelect,
  onAccept,
  onDecline,
  disabled,
}: {
  profile: FriendProfile
  onSelect: (id: string) => void
  onAccept: (id: string) => void
  onDecline: (id: string) => void
  disabled: boolean
}) {
  return (
    /* 🔴 The row STACKS below `sm` — it does not truncate. Side by side on a
       390px sheet the two buttons left ~150px for the name, and "Sample
       Requester A" rendered as "Sample Reques…", which is the one thing in the
       row a member needs to read before deciding. */
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl px-2 py-2">
      <button
        type="button"
        onClick={() => onSelect(profile.user_id)}
        className="flex w-full min-w-0 items-center gap-3 rounded-lg text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:w-auto sm:flex-1 dark:focus-visible:ring-brand-light"
      >
        <MemberAvatar profile={profile} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">
              {profile.display_name}
            </span>
            {profile.tier === 'empowered' && <EmpoweredBadge />}
          </span>
          <span className="block text-xs text-gray-600 dark:text-gray-400">wants to connect</span>
        </span>
      </button>
      {/* Accept carries the weight; Decline is quiet but never hidden. */}
      <div className="flex w-full flex-shrink-0 gap-2 pl-[52px] sm:w-auto sm:pl-0">
        <button
          type="button"
          onClick={() => onAccept(profile.user_id)}
          disabled={disabled}
          className={`flex-1 px-3 py-1.5 text-xs sm:flex-none ${FILLED_BUTTON}`}
        >
          Accept
        </button>
        <button
          type="button"
          onClick={() => onDecline(profile.user_id)}
          disabled={disabled}
          className="flex-1 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 transition-colors hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50 sm:flex-none dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-800 dark:focus-visible:ring-brand-light"
        >
          Decline
        </button>
      </div>
    </div>
  )
}

export function FriendsPanel({
  friends,
  pendingReceived,
  isLoading,
  error,
  onClose,
  onSelect,
  onAccept,
  onDecline,
  isMutating = false,
  onOpenDirectory,
}: FriendsPanelProps) {
  const [query, setQuery] = useState('')

  const showFilter = !isLoading && !error && friends.length > FILTER_THRESHOLD
  const visibleFriends = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return friends
    return friends.filter((f) => f.display_name.toLowerCase().includes(q))
  }, [friends, query])

  const isEmpty = !isLoading && !error && friends.length === 0 && pendingReceived.length === 0

  const subtitle = error
    ? 'Could not be loaded'
    : isLoading
      ? 'Loading your connections…'
      : (friends.length === 0
          ? 'No connections yet'
          : `${friends.length} ${friends.length === 1 ? 'connection' : 'connections'}`) +
        (pendingReceived.length > 0 ? ` · ${pendingReceived.length} waiting on you` : '')

  return (
    <PanelShell
      title="Friends"
      subtitle={subtitle}
      icon={<PeopleIcon />}
      onClose={onClose}
      closeLabel="Close friends list"
    >
      {error ? (
        <PanelError title="Your friends list could not be loaded" />
      ) : isLoading ? (
        <MemberListSkeleton />
      ) : isEmpty ? (
        <PanelEmpty
          icon={<PeopleIcon className="h-8 w-8" />}
          title="No friends yet"
          body="Your neighbors are already here. Find the people in your slices and send the first request."
          action={
            onOpenDirectory && (
              <button
                type="button"
                onClick={onOpenDirectory}
                className={`mt-5 px-4 py-2 text-sm ${FILLED_BUTTON}`}
              >
                Browse the Member Directory
              </button>
            )
          }
        />
      ) : (
        <>
          {/* Requests first, in coral: this is the only part that needs the
              member to do something, and in the old panel it looked exactly
              like the part that does not. */}
          {pendingReceived.length > 0 && (
            <section className="mx-2 mt-3 rounded-xl border border-brand-coral/30 bg-brand-coral/[0.06] p-2 dark:border-brand-coral/25 dark:bg-brand-coral/[0.08]">
              <h3 className="flex items-center gap-2 px-2 pb-1 pt-1 text-xs font-bold uppercase tracking-wide text-brand-coral-text dark:text-brand-coral">
                Friend requests
                <span className="rounded-full bg-brand-coral px-1.5 py-0.5 text-[0.625rem] font-bold leading-none text-gray-900">
                  {pendingReceived.length}
                </span>
              </h3>
              <div className="divide-y divide-brand-coral/15 dark:divide-brand-coral/15">
                {pendingReceived.map((p) => (
                  <RequestRow
                    key={p.user_id}
                    profile={p}
                    onSelect={onSelect}
                    onAccept={onAccept}
                    onDecline={onDecline}
                    disabled={isMutating}
                  />
                ))}
              </div>
            </section>
          )}

          {friends.length > 0 && (
            <section className="pb-3 pt-3">
              <h3 className="px-4 pb-1 text-xs font-bold uppercase tracking-wide text-gray-600 dark:text-gray-400">
                Your friends
              </h3>
              {/* The filter belongs INSIDE this section, not in the shell's
                  toolbar. Pinned at the top it sat over the requests block,
                  which it does not filter, and read as a search of the whole
                  panel. */}
              {showFilter && (
                <div className="px-2 pb-2 pt-1">
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Filter by name"
                    aria-label="Filter friends by name"
                    className={PANEL_INPUT}
                  />
                </div>
              )}
              {visibleFriends.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-gray-600 dark:text-gray-400">
                  No friend matches “{query.trim()}”.
                </p>
              ) : (
                <div className="flex flex-col gap-0.5 px-2">
                  {visibleFriends.map((p) => (
                    <MemberRow key={p.user_id} profile={p} onSelect={onSelect} ring />
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </PanelShell>
  )
}

/* ---------------------------------------------------------------- wired -- */

interface FriendsListProps {
  onClose: () => void
  onOpenDirectory?: () => void
}

export default function FriendsList({ onClose, onOpenDirectory }: FriendsListProps) {
  const [, navigate] = useLocation()
  const { friends, pendingReceived, isLoading, error } = useFriendsList()
  const acceptFriendRequest = useAcceptFriendRequest()
  const removeFriend = useRemoveFriend()

  return (
    <FriendsPanel
      friends={friends}
      pendingReceived={pendingReceived}
      isLoading={isLoading}
      error={error}
      onClose={onClose}
      onSelect={(userId) => {
        navigate('/profile/' + userId)
        onClose()
      }}
      onAccept={(userId) => acceptFriendRequest.mutate(userId)}
      onDecline={(userId) => removeFriend.mutate(userId)}
      isMutating={acceptFriendRequest.isPending || removeFriend.isPending}
      onOpenDirectory={onOpenDirectory}
    />
  )
}
