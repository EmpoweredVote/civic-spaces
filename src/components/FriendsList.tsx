/**
 * The Friends panel, opened from the nav rail (AppShell `activePanel === 'friends'`).
 *
 * It is a real dialog now, not a bare `fixed inset-0` sheet: a centred card from
 * `sm` up, a bottom sheet below it, over a dismissable backdrop, with Escape,
 * `role="dialog"` and a focus landing point. The old sheet had none of those and
 * on a desktop monitor it painted a white field with one narrow column of rows
 * down the left edge, while every other surface in the app is a rounded card on
 * a tinted page.
 *
 * Split in two on purpose: `FriendsPanel` is presentational and takes its data as
 * props, so `/friends-harness.html` can mount it on mock profiles for the
 * light/dark x desktop/mobile check. The default export is the wired one.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'wouter'
import { motion, useReducedMotion } from 'motion/react'
import Skeleton, { SkeletonTheme } from 'react-loading-skeleton'
import 'react-loading-skeleton/dist/skeleton.css'
import { useFriendsList } from '../hooks/useFriends'
import { useAcceptFriendRequest, useRemoveFriend } from '../hooks/useFriendship'
import { useIsDarkMode } from '../hooks/useIsDarkMode'
import EmpoweredBadge from './EmpoweredBadge'
import MemberAvatar from './MemberAvatar'
import type { FriendProfile } from '../hooks/useFriends'

/** Above this many friends the list stops being scannable, so a filter appears. */
const FILTER_THRESHOLD = 6

/**
 * The one filled control in the panel, in both schemes.
 *
 * 🔴 `brand-btn` (#005366) is the LIGHT-mode button. In dark mode the brand
 * primary is `brand-light` (#59B0C4) — see the token comments in index.css — and
 * #003E4D on it is 4.71:1. Painting #005366 on gray-900 instead gives a button
 * that is barely distinguishable from the card it sits on.
 */
const FILLED_BUTTON =
  'rounded-lg font-semibold bg-brand-btn text-white transition hover:bg-brand-hover disabled:opacity-50 ' +
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-white ' +
  'dark:bg-brand-light dark:text-brand-hover dark:hover:brightness-110 dark:focus-visible:ring-brand-light dark:focus-visible:ring-offset-gray-900'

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

/* ---------------------------------------------------------------- icons -- */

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

function PeopleIcon({ className = '' }: { className?: string }) {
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

function ChevronIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className="h-4 w-4 flex-shrink-0 text-gray-400 dark:text-gray-500 opacity-0 -translate-x-1 transition group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0"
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

/* ----------------------------------------------------------------- rows -- */

function FriendRow({ profile, onSelect }: { profile: FriendProfile; onSelect: (id: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(profile.user_id)}
      className="group w-full flex items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-brand-muted dark:hover:bg-white/[0.04] focus:outline-none focus-visible:ring-2 focus-visible:ring-brand dark:focus-visible:ring-brand-light"
    >
      <MemberAvatar profile={profile} ring />
      <span className="flex-1 min-w-0 flex items-center gap-1.5">
        <span className="text-sm font-semibold text-gray-900 dark:text-gray-100 truncate">
          {profile.display_name}
        </span>
        {profile.tier === 'empowered' && <EmpoweredBadge />}
      </span>
      <ChevronIcon />
    </button>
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
    /* 🔴 The row STACKS below `sm` — it does not truncate. Side by side on a 390px
       sheet the two buttons left ~150px for the name and "Sample Requester A"
       rendered as "Sample Reques…", which is the one thing in the row a member
       needs to read before deciding. */
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl px-2 py-2">
      <button
        type="button"
        onClick={() => onSelect(profile.user_id)}
        className="flex w-full min-w-0 items-center gap-3 text-left rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:w-auto sm:flex-1 dark:focus-visible:ring-brand-light"
      >
        <MemberAvatar profile={profile} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="text-sm font-semibold text-gray-900 dark:text-gray-100 truncate">
              {profile.display_name}
            </span>
            {profile.tier === 'empowered' && <EmpoweredBadge />}
          </span>
          <span className="block text-xs text-gray-600 dark:text-gray-400">
            wants to connect
          </span>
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
          className="flex-1 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 transition-colors hover:bg-gray-100 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:flex-none dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-800 dark:focus-visible:ring-brand-light"
        >
          Decline
        </button>
      </div>
    </div>
  )
}

/* --------------------------------------------------------------- states -- */

function FriendsSkeleton() {
  const isDark = useIsDarkMode()
  return (
    <SkeletonTheme
      baseColor={isDark ? '#374151' : '#f3f4f6'}
      highlightColor={isDark ? '#4b5563' : '#e5e7eb'}
    >
      <div className="flex flex-col gap-1 px-2 py-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 px-2 py-2">
            <Skeleton circle width={40} height={40} />
            <div className="flex-1">
              <Skeleton width={`${55 - i * 5}%`} height={14} />
            </div>
          </div>
        ))}
      </div>
    </SkeletonTheme>
  )
}

function EmptyState({ onOpenDirectory }: { onOpenDirectory?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-muted dark:bg-white/[0.06]">
        <PeopleIcon className="h-8 w-8 text-brand dark:text-brand-light" />
      </div>
      <p className="mt-4 text-base font-semibold text-gray-900 dark:text-gray-100">
        No friends yet
      </p>
      <p className="mt-1 max-w-[16rem] text-sm text-gray-600 dark:text-gray-400">
        Your neighbors are already here. Find the people in your slices and send the first
        request.
      </p>
      {onOpenDirectory && (
        <button
          type="button"
          onClick={onOpenDirectory}
          className={`mt-5 px-4 py-2 text-sm ${FILLED_BUTTON}`}
        >
          Browse the Member Directory
        </button>
      )}
    </div>
  )
}

/**
 * A failed read says so and stops. It never falls back to an empty list — "you
 * have no friends" and "we could not ask" are different sentences.
 */
function ErrorState() {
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
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m0 3.75h.008v.008H12v-.008zM21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      </div>
      <p className="mt-3 text-sm font-semibold text-gray-900 dark:text-gray-100">
        Your friends list could not be loaded
      </p>
      <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
        Close this and open it again in a moment.
      </p>
    </div>
  )
}

/* ---------------------------------------------------------------- panel -- */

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
  const panelRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const reduceMotion = useReducedMotion()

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

  const showFilter = !isLoading && !error && friends.length > FILTER_THRESHOLD
  const visibleFriends = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return friends
    return friends.filter((f) => f.display_name.toLowerCase().includes(q))
  }, [friends, query])

  const isEmpty = !isLoading && !error && friends.length === 0 && pendingReceived.length === 0

  return (
    <div className="fixed inset-0 z-50">
      {/* Backdrop — dismissable, which the old full-bleed sheet had no room for. */}
      <motion.button
        type="button"
        aria-label="Close friends list"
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
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="friends-panel-title"
          initial={reduceMotion ? false : { opacity: 0, y: 24, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: 'spring', stiffness: 380, damping: 32 }}
          className="relative flex w-full max-h-[88vh] flex-col overflow-hidden rounded-t-2xl border border-gray-200/70 bg-white shadow-2xl sm:max-w-md sm:rounded-2xl dark:border-white/[0.08] dark:bg-gray-900"
        >
          {/* Grab handle, sheet only. */}
          <div className="flex justify-center pt-2 sm:hidden" aria-hidden="true">
            <div className="h-1 w-10 rounded-full bg-gray-300 dark:bg-gray-700" />
          </div>

          {/* Header — the one teal band that tells you whose product this is. */}
          <div className="flex flex-shrink-0 items-center gap-3 border-b border-gray-200/80 bg-brand-muted px-4 py-3.5 dark:border-white/[0.07] dark:bg-white/[0.03]">
            <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-brand text-white dark:bg-brand-light dark:text-brand-hover">
              <PeopleIcon className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2
                id="friends-panel-title"
                className="text-base font-bold leading-tight text-gray-900 dark:text-gray-100"
              >
                Friends
              </h2>
              {/* Always a line here, in every state. Dropping it while loading
                  shrank the header and the whole panel jumped when the read came
                  back. */}
              <p className="text-xs text-gray-600 dark:text-gray-400">
                {error
                  ? 'Could not be loaded'
                  : isLoading
                    ? 'Loading your connections…'
                    : (friends.length === 0
                        ? 'No connections yet'
                        : `${friends.length} ${friends.length === 1 ? 'connection' : 'connections'}`) +
                      (pendingReceived.length > 0
                        ? ` · ${pendingReceived.length} waiting on you`
                        : '')}
              </p>
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              aria-label="Close friends list"
              className="flex-shrink-0 rounded-full p-1.5 text-gray-600 transition-colors hover:bg-white/70 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-white/[0.08] dark:hover:text-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand dark:focus-visible:ring-brand-light"
            >
              <CloseIcon />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto overscroll-contain px-2 pb-[env(safe-area-inset-bottom)]">
            {error ? (
              <ErrorState />
            ) : isLoading ? (
              <FriendsSkeleton />
            ) : isEmpty ? (
              <EmptyState onOpenDirectory={onOpenDirectory} />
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
                    {/* The filter belongs INSIDE this section, not above the panel.
                        At the top it sat over the requests block, which it does not
                        filter, and read as a search of the whole panel. */}
                    {showFilter && (
                      <div className="px-2 pb-2 pt-1">
                        <input
                          type="search"
                          value={query}
                          onChange={(e) => setQuery(e.target.value)}
                          placeholder="Filter by name"
                          aria-label="Filter friends by name"
                          className="w-full rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-900 placeholder-gray-500 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-brand dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 dark:placeholder-gray-400 dark:focus:ring-brand-light"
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
                          <FriendRow key={p.user_id} profile={p} onSelect={onSelect} />
                        ))}
                      </div>
                    )}
                  </section>
                )}
              </>
            )}
          </div>
        </motion.div>
      </div>
    </div>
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
