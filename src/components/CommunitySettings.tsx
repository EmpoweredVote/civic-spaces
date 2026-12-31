import { useState } from 'react'
import { toast } from 'sonner'
import { useCommunitySettings, useMyCommunityDisplay } from '../hooks/useCommunitySettings'

/**
 * The Settings group of a community's Manage tab — Phase 20-02, plan 3 §8.1.
 *
 * 🔑 TWO SETTINGS, TWO QUESTIONS, NEVER ONE CONTROL. `roster_visibility` is
 * INWARD — who may enumerate the membership — and `allow_member_display` is
 * OUTWARD — may a member advertise this community at all. The phase design §7.5
 * keeps them apart deliberately; collapsing them would make a community that
 * wants its members to know each other also a community its members may
 * advertise.
 *
 * 🔴 THE OUTWARD ONE SAYS WHAT IT OVERRIDES. It is a veto over every member's own
 * choice, and a moderator turning it on is widening what the community discloses
 * about itself — "for the PTA case that is a list of parents at a named school."
 *
 * ⛔ NO "any member may invite" SWITCH. §8.3 scopes it out of this increment.
 */
export default function CommunitySettings({
  communityId,
  userId,
}: {
  /**
   * 🔑 THE ID, NOT THE ROW. Two callers mount this -- a community's own Manage
   * tab and the super-admin reader -- and only one of them holds a CommunityInfo.
   * Taking the whole row would have meant a cast at the other call site, which is
   * a type error with a hat on.
   */
  communityId: string
  userId: string | null
}) {
  // 🔴 These two come from the row, which this component is not given in full —
  //    CommunityInfo carries what the nav needs. Until the shell carries them,
  //    the form is the source of its own state and the server is the source of
  //    truth; a stale read would show the wrong toggle, so the save states what
  //    it set rather than the component pretending to know.
  const [roster, setRoster] = useState<'anonymous' | 'members'>('anonymous')
  const [allowDisplay, setAllowDisplay] = useState(false)
  const save = useCommunitySettings(communityId)
  const mine = useMyCommunityDisplay(communityId, userId)

  return (
    <div className="space-y-8">
      <section>
        <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
          Who can see who is here
        </h3>
        <div className="mt-2 space-y-2">
          {(
            [
              ['anonymous', 'Only moderators can see the member list.'],
              ['members', 'Any member can see the member list.'],
            ] as const
          ).map(([value, blurb]) => (
            <label key={value} className="flex items-start gap-2 text-sm">
              <input
                type="radio"
                name="roster"
                checked={roster === value}
                onChange={() => setRoster(value)}
                className="mt-0.5"
              />
              <span className="text-gray-700 dark:text-gray-300">{blurb}</span>
            </label>
          ))}
        </div>
        {/* 🔴 The one thing this setting does NOT do, said where it is changed:
            a member removed while the list was private stays unnamed in the
            history forever. Without this sentence a moderator could reasonably
            assume the opposite in either direction. */}
        <p className="mt-2 text-xs text-gray-600 dark:text-gray-400">
          Changing this does not change the past. Anyone removed while the member list was private
          stays unnamed in this community&rsquo;s history.
        </p>
      </section>

      <section>
        <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
          Can members show this community on their profile
        </h3>
        <label className="mt-2 flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={allowDisplay}
            onChange={(e) => setAllowDisplay(e.target.checked)}
            className="mt-0.5"
          />
          <span className="text-gray-700 dark:text-gray-300">
            Members may choose to show this community on their profile.
          </span>
        </label>
        <p className="mt-2 text-xs text-gray-600 dark:text-gray-400">
          Off by default, and it overrides every member&rsquo;s own choice. With it on, enough
          members choosing to show this community makes its existence &mdash; and part of who is in
          it &mdash; readable by people outside it.
        </p>
      </section>

      <button
        type="button"
        disabled={save.isPending}
        onClick={() =>
          save.mutate(
            { rosterVisibility: roster, allowMemberDisplay: allowDisplay },
            {
              onError: (e) => toast.error(e.message || 'That did not go through.'),
              onSuccess: () => toast.success('Settings saved.'),
            },
          )
        }
        className={
          save.isPending
            ? 'rounded-lg border border-gray-300 bg-gray-100 px-3 py-1.5 text-sm font-semibold text-gray-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400'
            : 'rounded-lg bg-brand-btn px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-hover'
        }
      >
        {save.isPending ? 'Saving…' : 'Save settings'}
      </button>

      {/* ---- The member's own switch, for the moderator as a member --------- */}
      <section className="border-t border-gray-200 pt-6 dark:border-gray-800">
        <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
          Your own profile
        </h3>
        <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">
          Off unless you turn it on, and the community setting above can override it.
        </p>
        <div className="mt-2 space-y-2">
          {(
            [
              [null, 'Do not show this community on my profile.'],
              ['friends', 'Show it to my friends.'],
              ['public', 'Show it to anyone.'],
            ] as const
          ).map(([value, blurb]) => (
            <label key={String(value)} className="flex items-start gap-2 text-sm">
              <input
                type="radio"
                name="my-display"
                checked={mine.scope === value}
                onChange={() =>
                  mine.set.mutate(
                    { scope: value },
                    { onError: (e) => toast.error(e.message || 'That did not go through.') },
                  )
                }
                className="mt-0.5"
              />
              <span className="text-gray-700 dark:text-gray-300">{blurb}</span>
            </label>
          ))}
        </div>
      </section>
    </div>
  )
}
