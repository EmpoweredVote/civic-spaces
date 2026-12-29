import { useState } from 'react'
import { useMemberSearch } from '../hooks/useMemberSearch'
import { useCreateCommunity } from '../hooks/useCreateCommunity'

/**
 * Stand up a community. This form is the whole of plan 1's deliverable: community
 * #3 costs a super-admin five minutes and costs this repo nothing.
 *
 * 🔴 THE MODERATOR FIELD GOES THROUGH `discoverable_members`, the lookup that
 * already exists. Chris ruled on 2026-12-10 that the lookup stays open to every
 * Connected account — the GRANT gates the invite, not the search — so there is
 * nothing here to build and nothing to widen. A second member search would be a
 * second place for the suspended-member filter to be forgotten.
 *
 * 🔴 THE PLACEHOLDERS NAME NOBODY. They used to read "Braver Angels" -- a real
 * organisation, as example copy, shipping to dist. check:write-access 92 did not
 * catch it because 92's predicate is a two-name denylist, and this branch has just
 * made the set of community names unbounded, so that denylist can never be a
 * general check again. Until it is, the rule is a habit: no real group's name as
 * an example.
 *
 * 🔴 THE SLUG IS PERMANENT AND THE FORM SAYS SO. It becomes the community's
 * geoid, which keys its slice, and nothing in this design renames one.
 */
function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export default function AdminCreateCommunity() {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [slugTouched, setSlugTouched] = useState(false)
  const [tagline, setTagline] = useState('')
  const [moderatorTerm, setModeratorTerm] = useState('')
  const [moderator, setModerator] = useState<{ id: string; name: string } | null>(null)

  const createCommunity = useCreateCommunity()
  const { data: candidates = [] } = useMemberSearch(
    moderator ? '' : moderatorTerm,
    true,
    null,
  )

  const effectiveSlug = slugTouched ? slug : slugify(name)
  const ready =
    name.trim() !== '' && effectiveSlug !== '' && moderator !== null && !createCommunity.isPending

  function reset() {
    setName('')
    setSlug('')
    setSlugTouched(false)
    setTagline('')
    setModeratorTerm('')
    setModerator(null)
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="rounded-lg bg-brand px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-brand/90 dark:bg-brand-light dark:text-gray-900 dark:hover:bg-brand-light/90"
      >
        Stand up a community
      </button>
    )
  }

  const field =
    'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-brand dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:placeholder:text-gray-400 dark:focus:ring-brand-light'
  const label = 'block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1'

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!ready || !moderator) return
        createCommunity.mutate(
          { name, slug: effectiveSlug, tagline, firstModerator: moderator.id },
          { onSuccess: () => { reset(); setOpen(false) } },
        )
      }}
      className="rounded-xl border border-gray-200/60 bg-white p-4 dark:border-white/[0.06] dark:bg-gray-900"
    >
      <h2 className="mb-4 text-sm font-semibold text-gray-900 dark:text-gray-100">
        Stand up a community
      </h2>

      <div className="space-y-4">
        <div>
          <label className={label} htmlFor="community-name">Name</label>
          <input
            id="community-name" className={field} value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Neighbourhood Association"
          />
        </div>

        <div>
          <label className={label} htmlFor="community-slug">Slug</label>
          <input
            id="community-slug" className={field} value={effectiveSlug}
            onChange={(e) => { setSlugTouched(true); setSlug(e.target.value) }}
            placeholder="neighbourhood-association"
          />
          <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">
            Permanent. It becomes this community’s geoid, and nothing renames one.
          </p>
        </div>

        <div>
          <label className={label} htmlFor="community-tagline">Tagline</label>
          <input
            id="community-tagline" className={field} value={tagline}
            onChange={(e) => setTagline(e.target.value)}
            placeholder="What this community is for"
          />
        </div>

        <div>
          <label className={label} htmlFor="community-moderator">First moderator</label>
          {moderator ? (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-gray-300 px-3 py-2 dark:border-gray-700">
              <span className="text-sm text-gray-900 dark:text-gray-100">{moderator.name}</span>
              <button
                type="button"
                onClick={() => { setModerator(null); setModeratorTerm('') }}
                className="text-xs font-medium text-gray-600 underline dark:text-gray-400"
              >
                Change
              </button>
            </div>
          ) : (
            <>
              <input
                id="community-moderator" className={field} value={moderatorTerm}
                onChange={(e) => setModeratorTerm(e.target.value)}
                placeholder="Search members by name"
              />
              {candidates.length > 0 && (
                <ul className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-gray-200 dark:border-gray-700">
                  {candidates.map((member) => (
                    <li key={member.user_id}>
                      <button
                        type="button"
                        onClick={() => setModerator({ id: member.user_id, name: member.display_name })}
                        className="w-full px-3 py-2 text-left text-sm text-gray-900 hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-gray-800"
                      >
                        {member.display_name}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">
            They run it from day one. A community created without one cannot be run.
          </p>
        </div>
      </div>

      <div className="mt-5 flex items-center gap-2">
        <button
          type="submit" disabled={!ready}
          className="rounded-lg bg-brand px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-brand/90 disabled:bg-gray-200 disabled:text-gray-600 dark:disabled:bg-gray-800 dark:disabled:text-gray-400 disabled:cursor-not-allowed dark:bg-brand-light dark:text-gray-900 dark:hover:bg-brand-light/90"
        >
          {createCommunity.isPending ? 'Creating…' : 'Create'}
        </button>
        <button
          type="button"
          onClick={() => { reset(); setOpen(false) }}
          className="rounded-lg px-3 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-800"
        >
          Cancel
        </button>
      </div>
    </form>
  )
}
