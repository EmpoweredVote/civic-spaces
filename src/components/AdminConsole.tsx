import { useState } from 'react'
import { useAuth } from '../hooks/useAuth'
import { useIsSuperAdmin } from '../hooks/useModQueue'
import { useState as useLocalState } from 'react'
import { formatDistanceToNow } from 'date-fns'
import { toast } from 'sonner'
import { useAdminCommunities } from '../hooks/useAdminCommunities'
import { useAdminTrail, usePlatformModerators } from '../hooks/useAdminCommunityRead'
import { useMemberSearch, MIN_SEARCH_LENGTH } from '../hooks/useMemberSearch'
import AdminCommunityReader from './AdminCommunityReader'
import AdminCreateCommunity from './AdminCreateCommunity'

/**
 * The super-admin console.
 *
 * 🔴 ITS OWN ROUTE, AND THAT IS THE POINT. The community console is a Manage tab
 * INSIDE a community, because a moderator manages the space they are standing in.
 * This one's whole job is to look ACROSS communities, so it has no community to
 * live inside (design §8.1).
 *
 * 🔴 A VIEWER WITHOUT THE FLAG GETS "NOT FOUND", never "you are not an admin".
 * The second sentence confirms the route exists and that there is something here
 * worth finding. Same reason `locatePost` returns one `unavailable` for not-found,
 * deleted and not-yours alike.
 *
 * 🔴 AND THE SCREEN IS NOT THE GATE. Every privileged call this page makes is
 * refused inside its own SECURITY DEFINER function, which re-reads the flag under
 * `civic_spaces.current_user_id()`. Hiding the page is courtesy; the function is
 * the authorisation.
 */
export default function AdminConsole() {
  const { userId, isLoading: authLoading } = useAuth()
  const { data: isSuperAdmin, isLoading: checkingTier } = useIsSuperAdmin(userId)
  const [search, setSearch] = useState('')
  const [open, setOpenCommunity] = useLocalState<{ id: string; name: string } | null>(null)

  const {
    data,
    isLoading,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useAdminCommunities({ search })

  // Nothing is said while the tier is still unknown: a flash of "not found"
  // followed by the console is a worse answer than a moment of nothing.
  if (authLoading || checkingTier) {
    return <div className="min-h-screen bg-gray-50 dark:bg-gray-950" />
  }

  if (!isSuperAdmin) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950 flex items-center justify-center p-6">
        <p className="text-sm text-gray-600 dark:text-gray-400">Not found.</p>
      </div>
    )
  }

  const rows = data?.pages.flatMap((page) => page.rows) ?? []

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        <header className="mb-6">
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">
            Communities
          </h1>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            Every community on the platform. Standing one up is a form here, not a migration.
          </p>
        </header>

        <AdminCreateCommunity />

        <div className="mt-8">
          <label htmlFor="community-search" className="sr-only">
            Search communities
          </label>
          <input
            id="community-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or slug"
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-brand dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:placeholder:text-gray-400 dark:focus:ring-brand-light"
          />
        </div>

        <div className="mt-4 space-y-2">
          {isLoading && (
            <p className="text-sm text-gray-600 dark:text-gray-400">Loading…</p>
          )}

          {/* The empty state is two different sentences, because the two situations
              have different next actions: no communities exist at all, or this
              search matched none of them. */}
          {!isLoading && rows.length === 0 && (
            <p className="text-sm text-gray-600 dark:text-gray-400">
              {search.trim() === ''
                ? 'No communities yet. The button above stands the first one up.'
                : `No community matches “${search.trim()}”.`}
            </p>
          )}

          {rows.map((community) => (
            <div
              key={community.id}
              data-testid="admin-community"
              className="rounded-xl border border-gray-200/60 bg-white p-4 dark:border-white/[0.06] dark:bg-gray-900"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                  {community.name}
                </h2>
                <code className="text-xs text-gray-600 dark:text-gray-400">
                  {community.slug}
                </code>
              </div>
              {community.tagline && (
                <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
                  {community.tagline}
                </p>
              )}
              {/* 🔴 OPENING THIS WRITES A TRAIL ROW. The label says so where the
                  click is, not in a tooltip and not after the fact: an admin who
                  does not know the read is recorded cannot be said to have
                  accepted that it is. */}
              <button
                type="button"
                onClick={() => setOpenCommunity(open?.id === community.id ? null : { id: community.id, name: community.name })}
                className="mt-2 rounded-lg border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
              >
                {open?.id === community.id ? 'Close' : 'Read inside (recorded)'}
              </button>

              {/* Rows stack on mobile rather than truncating. */}
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600 dark:text-gray-400">
                <span>
                  {community.memberCount} {community.memberCount === 1 ? 'member' : 'members'}
                </span>
                <span>
                  {community.moderatorCount}{' '}
                  {community.moderatorCount === 1 ? 'moderator' : 'moderators'}
                </span>
              </div>

              {open?.id === community.id && (
                <div className="mt-3">
                  <AdminCommunityReader
                    communityId={community.id}
                    communityName={community.name}
                    userId={userId}
                    onClose={() => setOpenCommunity(null)}
                  />
                </div>
              )}
            </div>
          ))}

          {/* ── Platform moderators and the trail ───────────────────── */}
          <PlatformModeratorsSection isSuperAdmin={!!isSuperAdmin} />
          <AdminTrailSection userId={userId} />

          {hasNextPage && (
            <button
              onClick={() => fetchNextPage()}
              disabled={isFetchingNextPage}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-100 disabled:bg-gray-200 disabled:text-gray-600 dark:disabled:bg-gray-800 dark:disabled:text-gray-400 disabled:cursor-not-allowed dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800"
            >
              {isFetchingNextPage ? 'Loading…' : 'Show more'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}


/**
 * Appointing and removing platform moderators — §8.1's last power for this
 * console, and the one plan 2 deliberately left here.
 *
 * 🔴 THE CONFIRM STEP STATES WHAT THE GRANT CARRIES. §12.1: a row in
 * `civic_spaces.moderators` holds `mod_action`, which is SECURITY DEFINER owned
 * by `postgres` with BYPASSRLS and carries PLATFORM-WIDE SUSPEND — not only
 * appeals. Chris answered the question that created these two rows with that
 * stated; anyone clicking this should read the same sentence he did.
 *
 * ⛔ NO LIST IS DERIVED FROM `public.admin_users`. A row there means "an admin of
 * something at EV" — EmpoweredDeb was added 2026-11-30 for CTC — not "someone who
 * should hold mod_action in this schema". `check:write-access` 98 fails on a seed
 * that selects from it, and the same rule governs this form: a human names an
 * account, one at a time.
 */
function PlatformModeratorsSection({ isSuperAdmin }: { isSuperAdmin: boolean }) {
  const [term, setTerm] = useLocalState('')
  const [confirm, setConfirm] = useLocalState<{ id: string; name: string } | null>(null)
  const [asSuper, setAsSuper] = useLocalState(false)
  const { moderators, appoint, remove } = usePlatformModerators()
  const found = useMemberSearch(term, true, null)
  const already = new Set(moderators.map((m) => m.userId))
  const superCount = moderators.filter((m) => m.isSuperAdmin).length

  return (
    <section className="rounded-xl border border-gray-200/60 bg-white p-4 dark:border-white/[0.06] dark:bg-gray-900">
      <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Platform moderators</h2>
      <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
        They work the moderation queue and decide appeals across every community.
      </p>

      {/* 🔴 WHO HOLDS IT NOW. Appoint and Remove are both guesses without this,
          and the console shipped with neither the list nor Remove -- so a bad
          appointment could only be undone with direct SQL. */}
      <ul className="mt-3 divide-y divide-gray-200 dark:divide-gray-800">
        {moderators.map((m) => (
          <li key={m.userId} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span className="text-gray-800 dark:text-gray-200">
              {m.displayName ?? 'Unknown account'}
              {m.isSuperAdmin && (
                <span className="ml-2 text-xs text-gray-500 dark:text-gray-400">Super-admin</span>
              )}
            </span>
            {/* 🔴 The last super-admin cannot be removed, and the reason is said
                here as well as refused in the function: nothing in the schema can
                repair a platform with none. */}
            <button
              type="button"
              disabled={m.isSuperAdmin && superCount <= 1}
              onClick={() =>
                remove.mutate(
                  { userId: m.userId },
                  { onError: (e) => toast.error(e.message || 'That did not go through.') },
                )
              }
              className={
                m.isSuperAdmin && superCount <= 1
                  ? 'rounded-md border border-gray-200 px-2 py-1 text-xs font-medium text-gray-500 dark:border-gray-800 dark:text-gray-500'
                  : 'rounded-md border border-gray-300 px-2 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800'
              }
              title={
                m.isSuperAdmin && superCount <= 1
                  ? 'The platform must keep at least one super-admin.'
                  : undefined
              }
            >
              Remove
            </button>
          </li>
        ))}
      </ul>

      {/* 🔴 ONLY A SUPER-ADMIN MAY HAND OUT THE SUPER-ADMIN FLAG, and the
          function refuses it either way. Hiding the box is courtesy. */}
      {isSuperAdmin && (
        <label className="mt-3 flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={asSuper}
            onChange={(e) => setAsSuper(e.target.checked)}
            className="mt-0.5"
          />
          <span className="text-gray-700 dark:text-gray-300">
            Appoint as super-admin — can create communities, read inside any of them, and appoint
            other super-admins.
          </span>
        </label>
      )}

      <input
        value={term}
        onChange={(e) => setTerm(e.target.value)}
        aria-label="Search members to appoint"
        placeholder="Search members…"
        className="mt-3 block w-full rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
      />

      {term.trim().length >= MIN_SEARCH_LENGTH && (
        <ul className="mt-2 divide-y divide-gray-200 dark:divide-gray-800">
          {/* ⚠ Anyone already holding it is filtered out: "appointing" an
              existing moderator is the path that could silently clear a
              super-admin's flag, and offering it invites exactly that click. */}
          {(found.data ?? []).filter((m) => !already.has(m.user_id)).map((m) => (
            <li key={m.user_id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="text-gray-800 dark:text-gray-200">{m.display_name}</span>
              {confirm?.id === m.user_id ? (
                <span className="flex flex-wrap items-center justify-end gap-2">
                  {/* 🔴 THE SENTENCE IS THE POINT OF THIS STEP. */}
                  <span className="text-xs text-gray-600 dark:text-gray-400">
                    This grants the moderation queue, appeals, and the power to suspend an account
                    across the whole platform.
                    {asSuper && ' And to create communities, read inside any of them, and appoint others.'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      appoint.mutate(
                        { userId: m.user_id, superAdmin: asSuper },
                        {
                          onError: (e) => toast.error(e.message || 'That did not go through.'),
                          onSuccess: () => {
                            setConfirm(null)
                            toast.success('Appointed.')
                          },
                        },
                      )
                    }
                    className="rounded-md bg-brand-btn px-2 py-1 text-xs font-semibold text-white hover:bg-brand-hover"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirm(null)}
                    className="rounded-md border border-gray-300 px-2 py-1 text-xs font-medium text-gray-700 dark:border-gray-700 dark:text-gray-300"
                  >
                    Cancel
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirm({ id: m.user_id, name: m.display_name })}
                  className="rounded-md border border-gray-300 px-2 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                >
                  Make platform moderator
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/**
 * The trail across every community, UNGROUPED — §8.5.
 *
 * 🔴 THIS IS THE SURFACE THE COLLAPSE DOES NOT APPLY TO. A community's own
 * History folds an administrator's reads to one entry per day so they cannot
 * bury a moderator's removals; the audit keeps every row, because a gap in it is
 * the thing an audit cannot recover.
 */
function AdminTrailSection({ userId }: { userId: string | null }) {
  const trail = useAdminTrail(null, userId)
  const rows = trail.data?.pages.flatMap((p) => p.rows) ?? []

  return (
    <section className="rounded-xl border border-gray-200/60 bg-white p-4 dark:border-white/[0.06] dark:bg-gray-900">
      <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
        Everything that has happened
      </h2>
      <p className="mt-1 mb-3 text-sm text-gray-600 dark:text-gray-400">
        Every row, across every community. A community&rsquo;s own history collapses repeated
        administrator reads; this does not.
      </p>
      {rows.length === 0 ? (
        <p className="text-sm text-gray-600 dark:text-gray-400">Nothing has been recorded yet.</p>
      ) : (
        <ul className="divide-y divide-gray-200 dark:divide-gray-800">
          {rows.map((r) => (
            <li key={r.entryId} className="py-2 text-sm">
              <p className="text-gray-800 dark:text-gray-200">
                {r.actorName ?? 'Someone'} · {r.action}
                {r.subjectName ? ` · ${r.subjectName}` : ''}
                {r.communityName ? ` · ${r.communityName}` : ''}
                {r.reasonLabel ? ` · ${r.reasonLabel}` : ''}
              </p>
              {r.reasonNote && (
                <p className="text-gray-600 dark:text-gray-400">{r.reasonNote}</p>
              )}
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {formatDistanceToNow(new Date(r.createdAt), { addSuffix: true })}
              </p>
            </li>
          ))}
        </ul>
      )}
      {trail.hasNextPage && (
        <button
          type="button"
          onClick={() => void trail.fetchNextPage()}
          className="mt-3 rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
        >
          Show more
        </button>
      )}
    </section>
  )
}
