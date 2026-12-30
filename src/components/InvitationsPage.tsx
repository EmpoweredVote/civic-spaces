import { useLocation } from 'wouter'
import { useAuth } from '../hooks/useAuth'
import { useMyInvites } from '../hooks/useMyInvites'
import InvitationCard from './InvitationCard'

/**
 * `/invitations` — the member surface for accepting or declining.
 *
 * 🔴 A ROUTE, AND A FULL SCREEN, which is a decision rather than a layout
 * accident. These are terms someone is agreeing to; they belong somewhere with
 * room to read them, not in a corner of a sidebar behind a badge. It also makes
 * the notification's click target trivial — one path, no tab state to restore.
 *
 * It hides the shell rather than unmounting it, the same way `/profile`,
 * `/accounts` and `/admin` do: AppShell holds the scroll positions and the open
 * thread, and someone who steps aside to answer an invitation should come back
 * to the conversation they were in, not to the top of it.
 */
export default function InvitationsPage() {
  const [, navigate] = useLocation()
  const { userId, isLoading: authLoading } = useAuth()
  const { invites, isLoading } = useMyInvites(userId)

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="mb-6 text-sm font-medium text-gray-600 underline-offset-2 hover:underline dark:text-gray-400"
        >
          ← Back
        </button>

        <header className="mb-6">
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">Invitations</h1>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            Each one tells you who can read the space before you join it.
          </p>
        </header>

        {authLoading || isLoading ? (
          // Nothing rather than an empty state: "no invitations" shown for a
          // moment and then replaced by three of them reads as a glitch, and on
          // this surface it reads as one that lost something.
          <div className="h-32" />
        ) : invites.length === 0 ? (
          <p className="text-sm text-gray-600 dark:text-gray-400">
            You have no invitations waiting.
          </p>
        ) : (
          <div className="space-y-5">
            {invites.map((invite) => (
              <InvitationCard key={invite.inviteId} invite={invite} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
