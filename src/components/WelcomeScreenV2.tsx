import { useRef } from 'react'
import { PlacePicker } from './PlacePicker'
import { CARD, FOCUS } from './explore/exploreUi'
import {
  CivicIcon,
  GlobeIcon,
  IconTile,
  InfoDialog,
  PersonIcon,
  ShieldIcon,
  SpeechIcon,
  Svg,
  type InfoContent,
  type Tone,
} from './WelcomeScreen'
import type { ResolvedPlace } from '../lib/placeResolve'

/**
 * The signed-out homepage (version 2, 2026-12-01). It replaced the original
 * layout, whose shared pieces (icons, InfoDialog) still live in WelcomeScreen.tsx.
 *
 * One action: explore a place without an account. No city preview and no
 * Popular chips; the headline, one line, the picker, and the three messages
 * compact enough to share the first screen at a laptop size (1366x768).
 *
 * The copy rules in WelcomeScreen.tsx's header apply here unchanged: never
 * "anonymous", never "it never leaves your browser", and the wall in front of
 * posting (a Connected account) is named before anything is pressed — in the
 * participation dialog here.
 */

const PARTICIPATION: InfoContent = {
  eyebrow: 'Connected participation',
  title: 'How participation works',
  lead: 'Reading is open to everyone. Participation stays rooted in the communities people call home.',
  points: [
    // 🔴 "public conversations": Volunteer did not open (D-28).
    'Anyone can browse the public conversations in Civic Spaces.',
    // 🔴 BOTH walls (D-11): an address alone is not Connected.
    'A Connected account, with your address set, links you to the places you live — your city, county, state and more.',
    'Posting and replying belong to the people who live in that civic space, and each person gets one voice.',
    // slices_count_max_check: current_member_count <= 6000.
    'Local groups, called slices, are capped at 6,000 people — so even a large city keeps a small-town feel.',
  ],
  action: { label: 'Create a Connected account', href: 'https://accounts.empowered.vote' },
}

const PRIVACY: InfoContent = {
  eyebrow: 'Your address and identity',
  title: 'How privacy works',
  lead: 'Your address helps verify where you live. You post using a handle.',
  points: [
    // The address lives in the ev-accounts profile — validated, encrypted, beside
    // its privacy controls — not in this app (CLAUDE.md, "never stores").
    'Your address is stored separately, in your Empowered.vote account, as part of verifying where you live.',
    'Civic Spaces receives only the civic boundaries your address falls inside.',
    'Other members see your handle, not your name.',
  ],
}

function ArrowIcon() {
  return (
    <Svg className="h-3.5 w-3.5">
      <path d="m9 6 6 6-6 6" />
    </Svg>
  )
}

/**
 * The shell of one of the three items: icon tile, heading, summary.
 *
 * 🔴 The title is a real `<h3>` again, and getting there is the whole reason
 * the explore item's root changed shape. It was a `<span>` because that item
 * was a whole-card `<button>`, whose content model is phrasing content only —
 * so the three titles left the document outline, and the screen had an `<h2>`
 * with nothing under it.
 *
 * `role="heading" aria-level="3"` is the obvious repair and it does NOT work
 * here. ARIA gives `button` presentational children: every role inside a
 * button is dropped, so that attribute would have restored the outline on the
 * two `<section>` items and silently done nothing on the one item it was added
 * for — a fix that passes review and half-ships. The item's root had to stop
 * being a button; see the explore item below for how it keeps its whole-card
 * click without one.
 *
 * The `data-*` hooks stay. They are what `shoot-welcome.mjs` measures, they
 * survive the next tag change, and `auditProbe`'s advice when a selector
 * cannot be narrowed is to give the element its own hook.
 */
function ItemBody({
  icon,
  tone,
  title,
  summary,
  children,
}: {
  icon: React.ReactNode
  tone: Tone
  title: string
  summary: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <>
      <IconTile tone={tone}>{icon}</IconTile>
      <div className="min-w-0 flex-1 md:w-full">
        <h3 data-welcome-item-title className="text-base font-semibold text-gray-900 dark:text-gray-100">
          {title}
        </h3>
        <p data-welcome-item-summary className="mt-1 text-sm leading-snug text-gray-600 dark:text-gray-400">
          {summary}
        </p>
        {children}
      </div>
    </>
  )
}

const ITEM = `${CARD} flex items-start gap-4 p-4 text-left sm:p-5 md:flex-col md:items-center md:gap-3 md:text-center`

/**
 * The line at the foot of an item that says the item does something.
 *
 * 🔴 All three items get one, and all three are real `<button>`s. An item that
 * acts on a click and shows nothing at rest reads as decoration: the explore
 * card shipped that way and was the one thing on the screen a visitor could
 * press without knowing it. Hover and `cursor-pointer` are not an answer —
 * neither exists on a touch device, and neither is visible before the pointer
 * arrives.
 *
 * Cost is zero: the two popup items were already a line taller, so the row's
 * height was set by them and is unchanged.
 */
const AFFORDANCE =
  'mt-2 inline-flex items-center gap-1 text-sm font-bold text-brand underline underline-offset-2 dark:text-brand-light'

/**
 * 🔴 `data-welcome-item` is how `shoot-welcome.mjs` addresses these three, and
 * it stays that way even though the row is now three `<section>`s and
 * `section:nth-of-type(N)` would once again resolve.
 *
 * It resolving is not the same as it being right. When this layout landed the
 * row WAS heterogeneous — one `<button>`, two `<section>`s — and the guard,
 * still carrying the old screen's `section:nth-of-type(1..3)`, slid one place
 * along and audited the privacy popup while calling it the speak card. The row
 * has changed shape twice in four days. A key names the item; a position names
 * whatever is standing there, so re-ordering the row or changing a root's tag
 * cannot re-point an assertion at its neighbour.
 */
type ItemKey = 'explore' | 'speak' | 'privacy'

/** An item whose details open in the same InfoDialog the original uses. */
function InfoItem({
  itemKey,
  icon,
  tone,
  title,
  summary,
  linkLabel,
  content,
}: {
  itemKey: ItemKey
  icon: React.ReactNode
  tone: Tone
  title: string
  summary: string
  linkLabel: string
  content: InfoContent
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  return (
    <section data-welcome-item={itemKey} className={ITEM}>
      <ItemBody icon={icon} tone={tone} title={title} summary={summary}>
        <button
          type="button"
          aria-haspopup="dialog"
          data-welcome-item-affordance
          onClick={() => dialogRef.current?.showModal()}
          className={`${AFFORDANCE} cursor-pointer rounded hover:no-underline ${FOCUS}`}
        >
          {linkLabel}
          <ArrowIcon />
        </button>
      </ItemBody>
      <InfoDialog dialogRef={dialogRef} icon={icon} tone={tone} content={content} />
    </section>
  )
}

export function WelcomeScreenV2({
  loginUrl,
  onResolved,
}: {
  loginUrl: string
  onResolved: (place: ResolvedPlace) => void
}) {
  const pickerRef = useRef<HTMLDivElement>(null)

  function focusSearch() {
    const input = pickerRef.current?.querySelector('input')
    if (!input) return
    input.scrollIntoView({ block: 'center', behavior: 'smooth' })
    input.focus({ preventScroll: true })
  }

  return (
    <div data-welcome-screen="v2" className="flex flex-1 flex-col px-4 md:px-8">
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col">
        {/* Hero + the three items share the first fold from lg up. */}
        <div className="flex flex-col justify-center gap-10 py-10 md:py-14 lg:min-h-[calc(100dvh-5rem)] lg:gap-12 lg:py-8">
          <div className="flex flex-col items-center text-center">
            <h2 className="max-w-4xl text-balance text-5xl font-bold leading-[1.02] tracking-tight text-gray-900 sm:text-6xl xl:[@media(min-height:860px)]:text-7xl dark:text-gray-100">
              See what&rsquo;s happening <br className="hidden sm:block" />where you live.
            </h2>
            <p className="mt-4 text-balance text-lg text-gray-600 md:text-xl dark:text-gray-300">
              Explore any Civic Space without an account.
            </p>

            {/* The primary action. Left-aligned inside: a label, field and list
                read better that way than centred. */}
            <div ref={pickerRef} className={`${CARD} mt-8 w-full max-w-2xl p-5 text-left shadow-lg sm:p-6`}>
              <PlacePicker
                size="hero"
                onResolved={onResolved}
                label="Find your Civic Space"
                placeholder="Search a city or county"
                submitLabel="Explore"
                hideHelp
              />
            </div>

            <p className="mt-5 flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
              <PersonIcon />
              <span>
                Already a member?{' '}
                <a href={loginUrl} className={`rounded font-semibold text-brand underline hover:no-underline dark:text-brand-light ${FOCUS}`}>
                  Sign in
                </a>
              </span>
            </p>
          </div>

          <div className="grid gap-3 md:grid-cols-3 md:gap-4">
            {/* 🔴 The whole card is still the control — it focuses the search
                above — but the control is the "Find a place" button, whose
                `after:` box is stretched over the card by `after:absolute
                after:inset-0` against the section's `relative`.

                The root used to BE the button, and that cost the three titles
                their place in the document outline: a button may hold phrasing
                content only, so no `<h3>` could go in one, and ARIA's
                presentational-children rule means `role="heading"` inside a
                button is dropped too. One real button inside a `<section>`
                gets the outline back and keeps the big click target. It also
                makes all three items the same shape, which is what the guard's
                `[data-welcome-item]` assertions assume.

                Nothing else in this card is interactive, so the stretched box
                covers no other control. The focus ring lands on the line
                rather than the whole card now — the same place it lands on the
                two items beside it. */}
            <section
              data-welcome-item="explore"
              className={`${ITEM} group relative motion-safe:transition-colors hover:border-brand/40 dark:hover:border-brand-light/40`}
            >
              <ItemBody
                icon={<GlobeIcon className="h-6 w-6" />}
                tone="teal"
                title="Explore anywhere"
                summary={
                  <>
                    Search a city to read its local <br className="hidden md:block" />
                    conversations.
                  </>
                }
              >
                <button
                  type="button"
                  data-welcome-item-affordance
                  onClick={focusSearch}
                  className={`${AFFORDANCE} cursor-pointer rounded after:absolute after:inset-0 after:content-[''] group-hover:no-underline ${FOCUS}`}
                >
                  Find a place
                  <ArrowIcon />
                </button>
              </ItemBody>
            </section>

            <InfoItem
              itemKey="speak"
              icon={<SpeechIcon className="h-6 w-6" />}
              tone="coral"
              title="Speak where you live"
              summary="Join conversations in your local Civic Space using your handle."
              linkLabel="How participation works"
              content={PARTICIPATION}
            />

            <InfoItem
              itemKey="privacy"
              icon={<ShieldIcon className="h-6 w-6" />}
              tone="teal"
              title="How privacy works"
              summary="Your address helps verify where you live. You post using a handle."
              linkLabel="Learn more"
              content={PRIVACY}
            />
          </div>
        </div>

        <div className="mt-auto flex items-center justify-center gap-2 border-t border-gray-200 py-6 text-xs text-gray-600 sm:justify-start dark:border-white/10 dark:text-gray-400">
          <CivicIcon />
          Shared facts. Shared values. Shared solutions.
        </div>
      </div>
    </div>
  )
}
