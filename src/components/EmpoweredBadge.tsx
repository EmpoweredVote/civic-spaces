/**
 * The "Empowered civic leader" mark.
 *
 * 🔴 The colour is a BRAND TOKEN, not a stock Tailwind red. It was
 * `text-red-500` (#EF4444) until this change, which put a red that is not in
 * the palette next to brand coral (#FF5740) on the same row — in the member
 * list an #EF4444 star sits beside an #FF5740 avatar, two reds close enough to
 * read as a mistake rather than a choice.
 *
 * Measured against every surface the badge actually paints on (white, gray-50,
 * gray-100, gray-200 and brand-muted in light; gray-900, gray-800, gray-700 and
 * the brand-hover profile band in dark), scored for WCAG 1.4.11 non-text
 * contrast at 3:1, since the star is a graphic carrying status:
 *
 *   light  coral-text #CC4633  worst 3.78:1 on gray-200   (was 3.04:1)
 *   dark   coral      #FF5740  worst 3.28:1 on gray-700   (was 2.74:1, FAIL)
 *
 * So this also fixes a real failure: the old red did not clear 3:1 on gray-700.
 *
 * ⛔ Not brand-yellow, which is the better semantics for a star — gold reads as
 * distinction — but is 1.46:1 on white. Unusable in light mode at any size.
 * ⛔ Not brand teal either way: it scores well (6.66:1 light / 7.13:1 dark) and
 * does the job badly, because teal is the chrome. The header icon, the filled
 * buttons and two thirds of the avatars are already teal, so a teal star stops
 * reading as a mark at all. A mark's job outranks its number.
 *
 * The light/dark split is the convention the palette is built for:
 * `--color-brand-coral-text` exists precisely as the coral that holds up on a
 * light background.
 */
interface EmpoweredBadgeProps {
  className?: string
}

export default function EmpoweredBadge({ className = '' }: EmpoweredBadgeProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="currentColor"
      className={`w-4 h-4 text-brand-coral-text dark:text-brand-coral flex-shrink-0 ${className}`}
      aria-label="Empowered civic leader"
      role="img"
    >
      <title>Empowered civic leader</title>
      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
    </svg>
  )
}
