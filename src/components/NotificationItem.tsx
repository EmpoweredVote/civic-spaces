import { useLocation } from 'wouter'
import { formatDistanceToNow } from 'date-fns'
import { useProfileById } from '../hooks/useProfileById'
import type { Notification } from '../types/database'

function truncate(text: string, max: number): string {
  if (text.length <= max) return text
  return text.slice(0, 37) + '...'
}

/**
 * Returns the notification copy split into optional actor-name segment and
 * the rest of the text.  When actor_ids.length > 1 the copy is a single
 * non-interactive string; when there is exactly one actor the name becomes
 * a tappable element separate from the rest of the sentence.
 */
function getNotificationParts(
  notification: Notification,
  actorName: string,
): { actorSegment: string | null; restSegment: string } {
  const { event_type, event_count, actor_ids, reference_excerpt } = notification
  const singleActor = actor_ids.length === 1

  if (event_type === 'reply') {
    if (event_count === 1 && singleActor) {
      return { actorSegment: actorName, restSegment: ' replied to your post' }
    }
    const excerpt = reference_excerpt ? `'${truncate(reference_excerpt, 40)}'` : 'your post'
    return { actorSegment: null, restSegment: `${event_count} replies on your post ${excerpt}` }
  }

  if (event_type === 'friend_request') {
    if (singleActor) {
      return { actorSegment: actorName, restSegment: ' sent you a friend request' }
    }
    return { actorSegment: null, restSegment: `${actor_ids.length} people sent you a friend request` }
  }

  if (event_type === 'friend_accepted') {
    return { actorSegment: actorName, restSegment: ' accepted your friend request' }
  }

  if (event_type === 'warn') {
    return { actorSegment: null, restSegment: 'Your post was reviewed by a moderator' }
  }

  // 🔴 THE COMMUNITY NAME COMES FROM `reference_excerpt`, AND IT HAS TO.
  // The recipient of this notification is NOT YET A MEMBER, and all three
  // policies that reach a community key on membership — so they cannot read
  // `communities` at all, and no join here could reach the name. The DEFINER
  // trigger that writes the invite notification can, so it snapshots the name
  // into the column that already carries a reply's excerpt.
  // ⚠ A snapshot, so it goes stale if the community is renamed. Acceptable: the
  // card this leads to reads the live name, and the stale copy never decides
  // anything. Falls back to the generic noun rather than rendering 'null'.
  if (event_type === 'community_invite') {
    const community = reference_excerpt ? truncate(reference_excerpt, 40) : 'a community'
    return { actorSegment: actorName, restSegment: ` invited you to ${community}` }
  }

  // ── Plan 3: removal, appeal, reversal ───────────────────────────
  //
  // 🔴 THE REASON IS NOT IN THESE SENTENCES, AND THAT IS DELIBERATE. The bell
  // carries one line; the reason, the note and the Appeal action live on the
  // page it leads to (`/appeal/<action>`), which reads them from
  // `my_moderation_action` under the reader's own identity. Putting a reason in
  // a notification excerpt would mean writing it into a row that is never
  // re-read if the removal is reversed.
  //
  // ⚠ NO MODERATOR IS NAMED HERE EITHER. §8.4's table names the moderator to the
  //   community (History) and on the tombstone; the notification is about what
  //   happened to the READER.
  if (event_type === 'moderation_removed') {
    return { actorSegment: null, restSegment: 'Something of yours was removed. Read why, or appeal.' }
  }

  if (event_type === 'appeal_decided') {
    return { actorSegment: null, restSegment: 'Empowered.vote has decided your appeal.' }
  }

  // 🔑 TO THE MODERATOR WHO WAS OVERRULED. §8.4: "being reversed without being
  //    told is the thing that makes a moderator stop trusting the system they
  //    are volunteering inside."
  if (event_type === 'moderation_reversed') {
    return { actorSegment: null, restSegment: 'Empowered.vote reversed one of your removals.' }
  }

  return { actorSegment: singleActor ? actorName : null, restSegment: ' did something' }
}

interface NotificationItemProps {
  notification: Notification
  onTap: (n: Notification) => void
}

export default function NotificationItem({ notification, onTap }: NotificationItemProps) {
  const [, navigate] = useLocation()
  const { profile } = useProfileById(notification.actor_id)

  const actorName = profile?.display_name ?? 'Someone'
  const avatarUrl = profile?.avatar_url ?? null
  const { actorSegment, restSegment } = getNotificationParts(notification, actorName)
  const isUnread = !notification.is_read

  const relativeTime = formatDistanceToNow(new Date(notification.updated_at), {
    addSuffix: true,
  })

  const primaryActorId = notification.actor_ids[0] ?? null

  return (
    <button
      type="button"
      onClick={() => onTap(notification)}
      className="w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors focus:outline-none focus-visible:bg-gray-100 dark:focus-visible:bg-gray-800"
    >
      {/* Unread indicator */}
      <div className="flex-shrink-0 flex items-center justify-center w-4 pt-1">
        {isUnread && (
          <span className="w-2 h-2 rounded-full bg-brand" aria-label="Unread" />
        )}
      </div>

      {/* Avatar */}
      <div className="flex-shrink-0">
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt={actorName}
            className="w-6 h-6 rounded-full object-cover"
          />
        ) : (
          <div className="w-6 h-6 rounded-full bg-gray-300 dark:bg-gray-600 flex items-center justify-center">
            <span className="text-[10px] text-gray-600 dark:text-gray-300 font-medium">
              {actorName.charAt(0).toUpperCase()}
            </span>
          </div>
        )}
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0">
        <p className={`text-sm leading-snug ${isUnread ? 'font-semibold text-gray-900 dark:text-gray-100' : 'font-normal text-gray-700 dark:text-gray-300'}`}>
          {actorSegment && primaryActorId ? (
            <>
              <span
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation()
                  navigate('/profile/' + primaryActorId)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.stopPropagation()
                    navigate('/profile/' + primaryActorId)
                  }
                }}
                className="underline underline-offset-2 hover:text-brand dark:hover:text-brand-light transition-colors cursor-pointer"
                aria-label={`View ${actorSegment}'s profile`}
              >
                {actorSegment}
              </span>
              {restSegment}
            </>
          ) : (
            restSegment
          )}
        </p>
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{relativeTime}</p>
      </div>
    </button>
  )
}
