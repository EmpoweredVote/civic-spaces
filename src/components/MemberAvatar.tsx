/**
 * A member's avatar, with a branded fallback when they have no photo.
 *
 * The fallback used to be a flat `bg-gray-300` disc, repeated verbatim in
 * FriendsList and MemberDirectory. A list of those reads as a list of absences.
 * It now picks one of four EV brand tints from the user id, so the same person
 * is always the same colour and a list has some life in it.
 *
 * 🔴 Each tint carries its OWN text colour, and they are not interchangeable.
 * Coral is 3.14:1 against white — under AA — so its initial is `gray-900`
 * (5.05:1), and yellow's is too (10.9:1). Only the two teals take white or
 * near-white text. See the token comments in index.css.
 */
import type { ConnectedProfile } from '../types/database'

export interface AvatarProfile {
  user_id: string
  display_name: string
  avatar_url: string | null
  tier?: ConnectedProfile['tier']
}

/**
 * Background + initial colour, in both schemes. Index is stable per user id.
 *
 * 🔴 WEIGHTED, not four equal slices: two thirds of the table is the teal
 * family, and coral and yellow are one sixth each. Even weighting looked lively
 * across the eight rows of a friends list and turned the Member Directory —
 * which pages at 50 — into alternating confetti, with yellow (the highest
 * luminance of the four) pulling the eye down the column at every third row.
 * Accents stay accents.
 */
const TINTS = [
  'bg-brand text-white',
  'bg-brand-light text-brand-hover',
  'bg-brand-coral text-gray-900',
  'bg-brand text-white',
  'bg-brand-light text-brand-hover',
  'bg-brand-yellow text-gray-900',
] as const

/**
 * A small stable hash of the user id. Not security-bearing — it only has to be
 * the same number every render, so the same face is never two colours.
 */
function tintFor(userId: string): string {
  let h = 0
  for (let i = 0; i < userId.length; i++) {
    h = (h * 31 + userId.charCodeAt(i)) >>> 0
  }
  // `noUncheckedIndexedAccess` is on, and a modulo index cannot be proved in range.
  return TINTS[h % TINTS.length] ?? TINTS[0]
}

/**
 * The first character the member would recognise as theirs. `charAt(0)` splits
 * surrogate pairs, so an emoji or a non-BMP name rendered as half a character.
 */
function initialOf(displayName: string): string {
  const first = [...displayName.trim()][0] ?? '?'
  return first.toUpperCase()
}

interface MemberAvatarProps {
  profile: AvatarProfile
  /** px. 40 in list rows, 32 in dense ones. */
  size?: number
  /** A teal ring, for members the viewer is already connected to. */
  ring?: boolean
}

export default function MemberAvatar({ profile, size = 40, ring = false }: MemberAvatarProps) {
  const ringClass = ring
    ? 'ring-2 ring-brand/25 dark:ring-brand-light/30 ring-offset-2 ring-offset-white dark:ring-offset-gray-900'
    : ''
  const box = { width: size, height: size }

  if (profile.avatar_url) {
    return (
      <img
        src={profile.avatar_url}
        alt=""
        style={box}
        className={`rounded-full object-cover flex-shrink-0 ${ringClass}`}
      />
    )
  }

  return (
    <div
      style={box}
      aria-hidden="true"
      className={`rounded-full flex items-center justify-center flex-shrink-0 font-semibold select-none ${tintFor(
        profile.user_id
      )} ${ringClass}`}
    >
      <span style={{ fontSize: Math.round(size * 0.4) }}>{initialOf(profile.display_name)}</span>
    </div>
  )
}
