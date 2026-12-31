import { useState } from 'react'
import { toast } from 'sonner'
import { useCommunityRoster } from '../hooks/useCommunityRoster'
import { useCommunityInvites, useCommunityAdmin } from '../hooks/useCommunityAdmin'
import { useMemberSearch, MIN_SEARCH_LENGTH } from '../hooks/useMemberSearch'
import { useCommunityModeration } from '../hooks/useCommunityModeration'
import RemovalReasonPrompt from './RemovalReasonPrompt'
import { managedElsewhereNotice } from '../lib/invitationCard'
import type { CommunityInfo } from '../types/database'

/**
 * The People group of a community's Manage tab.
 *
 * 🔴 TWO READS OF PEOPLE, ON OPPOSITE SIDES OF ONE DISTINCTION (design §8.8):
 *   · the ROSTER is ATTRIBUTION — a moderator must see every member in order to
 *     act on one, suspended members included. It goes through `community_roster`
 *     and applies no suspension filter.
 *   · the INVITE SEARCH is DISCOVERY — "can I add them" — and goes through
 *     `discoverable_members`, which hides suspended accounts on the server.
 * Routing the roster through the search to "reuse" it takes a suspended member
 * off the one list a moderator needs them on. `check:write-access` 83, 84 and
 * 107 hold the two apart.
 *
 * 🔴 THE A1 GATE (C10). Where the community's slice is still `volunteer`, the
 * ev-accounts engine reconciles its roster on EVERY `/assign`: an accepted
 * invite is silently deleted on the invitee's next one, and a removal is
 * silently undone after it has been announced. Every membership write here is
 * disabled and explained. The server refuses them too — this is so a moderator
 * reads a sentence rather than a bare refusal.
 */
export default function CommunityPeople({
  community,
  sliceType,
  userId,
}: {
  community: CommunityInfo
  sliceType: string | null
  userId: string | null
}) {
  const [search, setSearch] = useState('')
  const [inviteTerm, setInviteTerm] = useState('')
  const [confirmAppoint, setConfirmAppoint] = useState<string | null>(null)
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null)

  const managedElsewhere = sliceType !== null && sliceType !== 'community'

  const roster = useCommunityRoster(community.id, { search, userId })
  const invites = useCommunityInvites(community.id, userId)
  const admin = useCommunityAdmin(community.id)
  const found = useMemberSearch(inviteTerm, true, null)
  const moderation = useCommunityModeration(community.id)

  const members = roster.data?.pages.flatMap((p) => p.rows) ?? []
  const sent = invites.data?.pages.flatMap((p) => p.rows) ?? []
  // 🔴 FROM THE SERVER, community-wide. Deriving it from `members` counted only
  //    the LOADED, SEARCH-FILTERED rows, so typing a name into the roster box
  //    made a three-moderator community report one and disabled "Step down"
  //    with a sentence that was simply untrue.
  // Pending to the top; the rest keep their recency order behind them.
  const ordered = [...sent].sort((a, b) => {
    if (a.status === b.status) return 0
    if (a.status === 'pending') return -1
    if (b.status === 'pending') return 1
    return 0
  })

  const moderatorCount = roster.data?.pages[0]?.moderatorCount ?? 0

  const fail = (e: Error) => toast.error(e.message || 'That did not go through.')

  return (
    <div className="space-y-8">
      {managedElsewhere && (
        <p
          data-testid="managed-elsewhere"
          className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200"
        >
          {/* 🔴 The name comes from the ROW. Written as a literal it would be a
              community display name in src/, which guard 92 fails on. */}
          {managedElsewhereNotice(community.name)}
        </p>
      )}

      {/* ---- Invite ---------------------------------------------------- */}
      <section>
        <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Invite someone</h3>
        <input
          type="search"
          value={inviteTerm}
          disabled={managedElsewhere}
          onChange={(e) => setInviteTerm(e.target.value)}
          placeholder="Search members by name"
          aria-label="Search members to invite"
          className={
            managedElsewhere
              ? 'mt-2 w-full rounded-lg border border-gray-200 bg-gray-100 px-3 py-2 text-sm text-gray-500 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-500'
              : 'mt-2 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100'
          }
        />
        {!managedElsewhere && inviteTerm.trim().length >= MIN_SEARCH_LENGTH && (
          <ul className="mt-2 space-y-1">
            {(found.data ?? []).map((p) => (
              <li key={p.user_id} className="flex items-center justify-between gap-3 text-sm">
                <span className="text-gray-800 dark:text-gray-200">{p.display_name}</span>
                <button
                  type="button"
                  onClick={() =>
                    admin.invite.mutate(
                      { p_community_id: community.id, p_invitee_id: p.user_id },
                      { onError: fail, onSuccess: () => setInviteTerm('') },
                    )
                  }
                  className="rounded-md bg-brand-btn px-3 py-1 text-xs font-semibold text-white hover:bg-brand-hover"
                >
                  Invite
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ---- Pending and past invites ---------------------------------- */}
      <section>
        <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
          Invitations sent
        </h3>
        {/* 🔴 PENDING FIRST, ALWAYS. The list is ordered created_at DESC and
            capped at a page, so a community that has sent 60 invites -- 45 of
            them declined or revoked -- could push an early PENDING invite past
            row 50, and the Revoke button exists only on rows that render. An
            invite nobody can revoke is the one state this surface must not
            reach. */}
        {sent.length === 0 ? (
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">None yet.</p>
        ) : (
          <ul className="mt-2 divide-y divide-gray-100 dark:divide-gray-800">
            {ordered.map((i) => (
              <li key={i.inviteId} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="text-gray-800 dark:text-gray-200">{i.inviteeName}</span>
                <span className="flex items-center gap-3">
                  <span className="text-xs text-gray-500 dark:text-gray-400">{i.status}</span>
                  {i.status === 'pending' && !managedElsewhere && (
                    <button
                      type="button"
                      onClick={() =>
                        admin.revoke.mutate({ p_invite_id: i.inviteId }, { onError: fail })
                      }
                      className="rounded-md border border-gray-300 px-2 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                    >
                      Revoke
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
        {invites.hasNextPage && (
          <button
            type="button"
            onClick={() => void invites.fetchNextPage()}
            disabled={invites.isFetchingNextPage}
            className="mt-3 rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
          >
            {invites.isFetchingNextPage ? 'Loading…' : 'Show more'}
          </button>
        )}
      </section>

      {/* ---- The roster ------------------------------------------------ */}
      <section>
        <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Members</h3>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search this community"
          aria-label="Search members of this community"
          className="mt-2 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
        />

        {members.length === 0 ? (
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
            {search ? 'No member matches that.' : 'Nobody here yet.'}
          </p>
        ) : (
          <ul data-testid="roster" className="mt-2 divide-y divide-gray-100 dark:divide-gray-800">
            {members.map((m) => (
              <li key={m.userId} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0">
                  <span className="block truncate text-gray-800 dark:text-gray-200">
                    {m.displayName}
                  </span>
                  {m.isModerator && (
                    <span className="text-xs text-gray-500 dark:text-gray-400">Moderator</span>
                  )}
                </span>

                <span className="flex shrink-0 items-center gap-2">
                  {m.isModerator ? (
                    <>
                      <label className="flex items-center gap-1 text-xs text-gray-600 dark:text-gray-400">
                        <input
                          type="checkbox"
                          checked={m.canInvite}
                          onChange={(e) =>
                            admin.setCanInvite.mutate(
                              {
                                p_community_id: community.id,
                                p_user_id: m.userId,
                                p_can_invite: e.target.checked,
                              },
                              { onError: fail },
                            )
                          }
                        />
                        can invite
                      </label>
                      <button
                        type="button"
                        disabled={moderatorCount <= 1}
                        onClick={() =>
                          admin.removeModerator.mutate(
                            { p_community_id: community.id, p_user_id: m.userId },
                            { onError: fail },
                          )
                        }
                        className={
                          moderatorCount <= 1
                            ? 'rounded-md border border-gray-200 px-2 py-1 text-xs font-medium text-gray-500 dark:border-gray-800 dark:text-gray-500'
                            : 'rounded-md border border-gray-300 px-2 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800'
                        }
                        title={
                          moderatorCount <= 1
                            ? 'A community must keep at least one moderator.'
                            : undefined
                        }
                      >
                        Step down
                      </button>
                    </>
                  ) : confirmAppoint === m.userId ? (
                    // 🔴 THE IRREVERSIBILITY IS IN THE CONFIRM STEP, not a
                    //    tooltip (design §8.3). Handing someone the keys is not
                    //    something to learn about by hovering.
                    <span className="flex items-center gap-2">
                      <span className="text-xs text-gray-600 dark:text-gray-400">
                        They will be able to remove posts, remove members and invite. Only
                        another moderator can undo this.
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          admin.appoint.mutate(
                            { p_community_id: community.id, p_user_id: m.userId },
                            { onError: fail },
                          )
                          setConfirmAppoint(null)
                        }}
                        className="rounded-md bg-brand-btn px-2 py-1 text-xs font-semibold text-white hover:bg-brand-hover"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmAppoint(null)}
                        className="rounded-md border border-gray-300 px-2 py-1 text-xs font-medium text-gray-700 dark:border-gray-700 dark:text-gray-300"
                      >
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmAppoint(m.userId)}
                      className="rounded-md border border-gray-300 px-2 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                    >
                      Make moderator
                    </button>
                  )}

                  {/* 🔴 REMOVE IS DISABLED AND EXPLAINED UNDER THE A1 GATE, like
                      every other membership write here: against a volunteer-typed
                      slice the ev-accounts engine would silently re-insert the
                      membership on the member's next /assign -- AFTER they had
                      been told they were removed, with a reason, in a History
                      entry that stays. The server refuses it too; this is so a
                      moderator reads a sentence rather than a bare refusal.
                      ⚠ A MODERATOR IS NOT REMOVABLE HERE. Step down first, which
                      keeps the last-moderator rule in one place. */}
                  {!m.isModerator && confirmRemove !== m.userId && (
                    <button
                      type="button"
                      disabled={managedElsewhere}
                      onClick={() => setConfirmRemove(m.userId)}
                      className={
                        managedElsewhere
                          ? 'rounded-md border border-gray-200 px-2 py-1 text-xs font-medium text-gray-500 dark:border-gray-800 dark:text-gray-500'
                          : 'rounded-md border border-gray-300 px-2 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800'
                      }
                    >
                      Remove
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}

        {confirmRemove && (
          <div className="mt-3">
            <RemovalReasonPrompt
              what={members.find((m) => m.userId === confirmRemove)?.displayName ?? 'this member'}
              busy={moderation.removeMember.isPending}
              onCancel={() => setConfirmRemove(null)}
              onConfirm={(reasonKey, reasonNote) => {
                moderation.removeMember.mutate(
                  {
                    p_community_id: community.id,
                    p_user_id: confirmRemove,
                    p_reason_key: reasonKey,
                    p_reason_note: reasonNote,
                  },
                  { onError: fail, onSuccess: () => setConfirmRemove(null) },
                )
              }}
            />
          </div>
        )}

        {roster.hasNextPage && (
          <button
            type="button"
            data-testid="roster-more"
            onClick={() => void roster.fetchNextPage()}
            disabled={roster.isFetchingNextPage}
            className="mt-3 rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
          >
            {roster.isFetchingNextPage ? 'Loading…' : 'Show more'}
          </button>
        )}
      </section>

      {/* ---- Leaving ---------------------------------------------------- */}
      <section>
        <button
          type="button"
          disabled={managedElsewhere}
          onClick={() =>
            admin.leave.mutate({ p_community_id: community.id }, { onError: fail })
          }
          className={
            managedElsewhere
              ? 'rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-500 dark:border-gray-800 dark:text-gray-500'
              : 'rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800'
          }
        >
          Leave this community
        </button>
      </section>
    </div>
  )
}
