import { useState } from 'react'
import { useAuth } from '../hooks/useAuth'
import { useIsSuperAdmin } from '../hooks/useModQueue'
import { useAdminCommunities } from '../hooks/useAdminCommunities'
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
            </div>
          ))}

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
