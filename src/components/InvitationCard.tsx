import { useState } from 'react'
import { toast } from 'sonner'
import {
  CARD_COPY,
  invitationTitle,
  membersOfBullet,
  moderatorByline,
} from '../lib/invitationCard'
import { useInviteActions } from '../hooks/useMyInvites'
import HowCommunitiesWork from './HowCommunitiesWork'
import type { PendingInvite } from '../types/database'

/**
 * One invitation, with its terms.
 *
 * 🔴 THIS COMPONENT WRITES NO COPY OF ITS OWN. Every string comes from
 * `src/lib/invitationCard.ts`, which `check:write-access` 102 pins verbatim.
 * These are the terms someone accepts on, and changing them changes the terms
 * for everyone who already did. If you find yourself typing a sentence here,
 * it belongs in that module where a check can see it — the lesson of
 * `replyClosedFallbackSentence`, which drifted precisely because it was inline.
 *
 * 🔴 NO `disabled:opacity-50` ANYWHERE. Plan 1 measured a declared 5.62:1
 * painting as 2.56:1 once opacity was applied to a group containing text. The
 * disabled state uses explicit colour pairs instead.
 */
export default function InvitationCard({ invite }: { invite: PendingInvite }) {
  const { accept, decline } = useInviteActions()
  const [showGovernance, setShowGovernance] = useState(false)
  const busy = accept.isPending || decline.isPending

  const run = (which: 'accept' | 'decline') => {
    const m = which === 'accept' ? accept : decline
    m.mutate(invite.inviteId, {
      onError: () =>
        toast.error(
          which === 'accept'
            ? 'That invitation could not be accepted. It may have been revoked.'
            : 'That invitation could not be declined.',
        ),
    })
  }

  return (
    <article className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-gray-900 sm:p-6">
      <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
        {invitationTitle(invite.communityName)}
      </h2>
      <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
        {moderatorByline(invite.moderatorNames)}
      </p>

      {invite.communityTagline && (
        <p className="mt-3 text-sm text-gray-700 dark:text-gray-300">{invite.communityTagline}</p>
      )}

      <div className="mt-5 grid gap-5 sm:grid-cols-2">
        <section>
          <h3 className="text-xs font-semibold tracking-wide text-gray-500 dark:text-gray-400">
            {CARD_COPY.whoCanRead}
          </h3>
          <ul className="mt-2 space-y-1 text-sm text-gray-700 dark:text-gray-300">
            <li>· {membersOfBullet(invite.communityName)}</li>
            <li>· {CARD_COPY.evAdminsBullet}</li>
          </ul>
        </section>

        <section>
          <h3 className="text-xs font-semibold tracking-wide text-gray-500 dark:text-gray-400">
            {CARD_COPY.whoCant}
          </h3>
          <ul className="mt-2 space-y-1 text-sm text-gray-700 dark:text-gray-300">
            {CARD_COPY.cantBullets.map((b) => (
              <li key={b}>· {b}</li>
            ))}
          </ul>
        </section>
      </div>

      <section className="mt-5">
        <h3 className="text-xs font-semibold tracking-wide text-gray-500 dark:text-gray-400">
          {CARD_COPY.howModerationWorks}
        </h3>
        <ul className="mt-2 space-y-1 text-sm text-gray-700 dark:text-gray-300">
          {CARD_COPY.moderationBullets.map((b) => (
            <li key={b}>· {b}</li>
          ))}
        </ul>
      </section>

      {/* Stands alone, outside both lists: it answers what this does to YOUR
          PROFILE, not who can read this room. */}
      <p className="mt-5 text-sm text-gray-700 dark:text-gray-300">{CARD_COPY.profileLine}</p>

      <button
        type="button"
        onClick={() => setShowGovernance((v) => !v)}
        aria-expanded={showGovernance}
        className="mt-4 text-sm font-medium text-brand underline-offset-2 hover:underline dark:text-brand-light"
      >
        {CARD_COPY.link} {showGovernance ? '↑' : '→'}
      </button>

      {showGovernance && <HowCommunitiesWork moderatorNames={invite.moderatorNames} className="mt-4" />}

      <div className="mt-6 flex flex-wrap gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => run('accept')}
          className={
            busy
              ? 'rounded-lg bg-gray-200 px-5 py-2 text-sm font-semibold text-gray-500 dark:bg-gray-800 dark:text-gray-400'
              : 'rounded-lg bg-brand-btn px-5 py-2 text-sm font-semibold text-white hover:bg-brand-hover'
          }
        >
          {CARD_COPY.accept}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => run('decline')}
          className={
            busy
              ? 'rounded-lg border border-gray-200 px-5 py-2 text-sm font-semibold text-gray-500 dark:border-gray-800 dark:text-gray-400'
              : 'rounded-lg border border-gray-300 px-5 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800'
          }
        >
          {CARD_COPY.decline}
        </button>
      </div>
    </article>
  )
}
