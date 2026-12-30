import { useState } from 'react'
import { useRoute, useLocation } from 'wouter'
import { formatDistanceToNow } from 'date-fns'
import { toast } from 'sonner'
import { useModerationAction, useFileAppeal } from '../hooks/useAppeal'
import { useAuth } from '../hooks/useAuth'

/**
 * `/appeal/:actionId` — what happened to you, why, and the way to contest it.
 *
 * 🔴 THE REMEDY IS REAL, WHICH IS WHY THIS PAGE EXISTS AT ALL. Chris, 2026-12-29:
 * "upholding an appeal reinstates, restores the post, and overrules the
 * moderator." An appeal is not a record of having looked.
 *
 * 🔴 IT RENDERS WHAT `my_moderation_action` RETURNS AND JOINS NOTHING ITSELF.
 * That function answers only to the subject of the action; a page that reached
 * past it — for the moderator's name, say — would be handing this reader
 * something the server deliberately did not send. §8.4's table names the
 * moderator to the COMMUNITY (History) and on the tombstone; this surface is
 * about what happened to the person reading it.
 *
 * 🔑 NOT-YOURS AND NOT-FOUND ARE ONE OUTCOME, deliberately — the same reason
 * `locatePost`'s `unavailable` covers not-found, deleted and not-yours alike.
 * Splitting them would let anyone probe whether an action id exists.
 */
export default function AppealPage() {
  const { userId } = useAuth()
  const [, params] = useRoute('/appeal/:actionId')
  const [, navigate] = useLocation()
  const actionId = params?.actionId ?? null

  const { data: action, isLoading } = useModerationAction(actionId, userId)
  const fileAppeal = useFileAppeal()
  const [statement, setStatement] = useState('')

  if (isLoading) {
    return <Frame onBack={() => navigate('/')}>Loading…</Frame>
  }

  if (!action) {
    return (
      <Frame onBack={() => navigate('/')}>
        <p className="text-sm text-gray-700 dark:text-gray-300">
          There is nothing here to appeal.
        </p>
      </Frame>
    )
  }

  const what = action.action === 'community_remove_member' ? 'removed from' : 'had a post removed in'
  const already = action.appealStatus !== null

  /**
   * 🔴 THE OVERRULED MODERATOR LANDS HERE TOO. `uphold_appeal` sends them a
   * `moderation_reversed` notification and §8.4 says why: "being reversed
   * without being told is the thing that makes a moderator stop trusting the
   * system they are volunteering inside." That notification routes to this page,
   * and before the final review it rendered "There is nothing here to appeal" --
   * the decision note they were promised was on screen nowhere.
   *
   * ⚠ They are NOT the subject, so none of the appeal copy below applies to
   *   them: no form, no "your appeal", and not the appellant's statement, which
   *   this function never returns to anyone.
   */
  const isMine = action.viewerIsSubject

  return (
    <Frame onBack={() => navigate('/')}>
      <h1 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
        {!isMine
          ? 'Empowered.vote reviewed one of your removals'
          : action.action === 'community_remove_member'
            ? 'You were removed from a community'
            : 'One of your posts was removed'}
      </h1>

      <p className="mt-2 text-sm text-gray-700 dark:text-gray-300">
        {isMine ? (
          <>
            You were {what} {action.communityName ?? 'a community'}{' '}
            {formatDistanceToNow(new Date(action.createdAt), { addSuffix: true })}.
          </>
        ) : (
          <>
            You removed {action.action === 'community_remove_member' ? 'a member' : 'a post'} in{' '}
            {action.communityName ?? 'a community'}{' '}
            {formatDistanceToNow(new Date(action.createdAt), { addSuffix: true })}.
          </>
        )}
      </p>

      <div className="mt-4 rounded-lg bg-gray-50 p-3 dark:bg-gray-800/60">
        <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
          Reason given
        </p>
        <p className="mt-1 text-sm text-gray-900 dark:text-gray-100">
          {action.reasonLabel ?? 'No reason recorded'}
        </p>
        {action.reasonNote && (
          <p className="mt-1 text-sm text-gray-700 dark:text-gray-300">{action.reasonNote}</p>
        )}
      </div>

      {!isMine ? (
        <div className="mt-5">
          <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
            {action.appealStatus === 'upheld' &&
              'Empowered.vote upheld an appeal against this and reversed it.'}
            {action.appealStatus === 'rejected' &&
              'Empowered.vote reviewed an appeal against this and let it stand.'}
            {action.appealStatus === 'pending' &&
              'Someone has appealed this to Empowered.vote.'}
            {action.appealStatus === null && 'Nobody has appealed this.'}
          </p>
          {action.decisionNote && (
            <p className="mt-1 text-sm text-gray-700 dark:text-gray-300">{action.decisionNote}</p>
          )}
          <p className="mt-3 text-xs text-gray-600 dark:text-gray-400">
            This appears in the community&rsquo;s history, where its members can read it.
          </p>
        </div>
      ) : already ? (
        <div className="mt-5">
          <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
            {action.appealStatus === 'pending' && 'Your appeal is with Empowered.vote.'}
            {action.appealStatus === 'upheld' &&
              'Empowered.vote upheld your appeal. The removal has been reversed.'}
            {action.appealStatus === 'rejected' &&
              'Empowered.vote reviewed your appeal and let the removal stand.'}
          </p>
          {action.decisionNote && (
            <p className="mt-1 text-sm text-gray-700 dark:text-gray-300">{action.decisionNote}</p>
          )}
        </div>
      ) : (
        <div className="mt-5">
          <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Appeal this</h2>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            Empowered.vote moderators read appeals, not this community&rsquo;s moderators. If they
            agree with you, the removal is reversed and the moderator is told why.
          </p>
          <textarea
            value={statement}
            onChange={(e) => setStatement(e.target.value)}
            rows={4}
            aria-label="Why this should be reversed"
            placeholder="Why should this be reversed?"
            className="mt-2 block w-full rounded-md border border-gray-300 bg-white px-2.5 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
          />
          <button
            type="button"
            disabled={fileAppeal.isPending}
            onClick={() =>
              fileAppeal.mutate(
                { actionId: action.entryId, statement: statement.trim() || null },
                {
                  onError: (e) => toast.error(e.message || 'That did not go through.'),
                  onSuccess: () => toast.success('Your appeal has been sent.'),
                },
              )
            }
            className={
              fileAppeal.isPending
                ? 'mt-3 rounded-lg border border-gray-300 bg-gray-100 px-3 py-1.5 text-sm font-semibold text-gray-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400'
                : 'mt-3 rounded-lg bg-brand-btn px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-hover'
            }
          >
            {fileAppeal.isPending ? 'Sending…' : 'Send appeal'}
          </button>
        </div>
      )}
    </Frame>
  )
}

function Frame({ children, onBack }: { children: React.ReactNode; onBack: () => void }) {
  return (
    <div className="min-h-screen bg-gray-50 px-4 py-8 dark:bg-gray-950">
      <div className="mx-auto max-w-xl rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
        <button
          type="button"
          onClick={onBack}
          className="mb-4 text-sm font-medium text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
        >
          ← Back
        </button>
        {children}
      </div>
    </div>
  )
}
