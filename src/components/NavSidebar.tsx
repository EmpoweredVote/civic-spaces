import { createContext, useContext, useState } from 'react'
import type React from 'react'
import type { SliceType, TabKey, SliceInfo, CommunityInfo } from '../types/database'
import { communityTabKey, parseCommunityTab } from '../lib/communityTabs'
import { useSliceNavLabel } from '../hooks/useJurisdictionName'
import { Emoji } from './Emoji'
import { PanelToggle } from './PanelToggle'
import civicSpacesLight from '../assets/tools/civic-spaces-symbol-light.svg'
import civicSpacesDark from '../assets/tools/civic-spaces-symbol-dark.svg'
import focusedCommunitiesLight from '../assets/tools/focused-communities-symbol-light.svg'
import focusedCommunitiesDark from '../assets/tools/focused-communities-symbol-dark.svg'
import essentialsIconLight from '../assets/tools/essentials-icon-light.svg'
import essentialsIconDark from '../assets/tools/essentials-icon-dark.svg'
import compassIconLight from '../assets/tools/compass-icon-light.svg'
import compassIconDark from '../assets/tools/compass-icon-dark.svg'
import readRankIconLight from '../assets/tools/readrank-icon-light.svg'
import readRankIconDark from '../assets/tools/readrank-icon-dark.svg'
import treasuryIconLight from '../assets/tools/treasury-tracker-icon-light.svg'
import treasuryIconDark from '../assets/tools/treasury-tracker-icon-dark.svg'
import triviaIconLight from '../assets/tools/ctc-icon-light.svg'
import triviaIconDark from '../assets/tools/ctc-icon-dark.svg'

interface NavSidebarProps {
  activeTab: TabKey
  onTabChange: (tab: TabKey) => void
  slices: Partial<Record<SliceType, SliceInfo>>
  /**
   * The communities this member belongs to, in the order they are shown.
   *
   * 🔴 EMPTY WHILE VISITING A PLACE, and AppShell is what empties it. A community is
   * not part of the place on screen, so its row disappears while visiting and comes
   * back on leaving — the same pair `placeSlices` used to produce for the single
   * volunteer tab, and what `check:place-entry` 8 reads.
   */
  communities: CommunityInfo[]
  isModerator?: boolean
  /**
   * 🔴 False for an observer, and the Community group's entries do not render.
   * Friends and the Member Directory both read member data — the directory reads
   * `civic_spaces.slice_members`, which is "which person lives in which
   * jurisdiction". The header already gates its copies of these inside
   * `{isAuthenticated && …}`; this rail was NOT gated, which is the half that
   * was missing.
   */
  isAuthenticated?: boolean
  /**
   * True while the viewer is looking at a place they named rather than at their
   * own spaces. 🔴 Only the section's heading changes: D-10 — nothing addresses
   * a viewer's place as theirs until it is. Which tabs exist is already decided
   * by `slices`, which AppShell hands over as `onScreenSlices`.
   */
  isVisitingPlace?: boolean
  activePanel: 'friends' | 'directory' | null
  onTogglePanel: (panel: 'friends' | 'directory') => void
  onOpenModQueue: () => void
  theme: 'light' | 'dark'
  /** 'pinned' = the always-on desktop rail; 'drawer' = rendered inside the mobile/tablet slide-over */
  variant?: 'pinned' | 'drawer'
  /** Pinned rail only: icons without labels. */
  collapsed?: boolean
  onToggleCollapsed?: () => void
}

/**
 * True inside the collapsed (icon-only) rail. A context rather than a prop, because
 * every row type below needs it and none of their callers otherwise care.
 */
const RailCollapsedContext = createContext(false)

/** Row layout shared by every rail item: a full row expanded, a centred icon collapsed. */
function rowLayout(collapsed: boolean) {
  return collapsed
    ? 'flex items-center justify-center w-full h-10 rounded-xl text-sm font-medium transition-colors'
    : 'flex items-center gap-3 w-full px-3 py-2.5 rounded-xl text-sm font-medium transition-colors text-left'
}

/** A section heading; collapsed, the section's top border is the only divider left. */
function SectionLabel({ children }: { children: React.ReactNode }) {
  const collapsed = useContext(RailCollapsedContext)
  if (collapsed) return null
  return (
    <span className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
      {children}
    </span>
  )
}

/** How many communities the rail lists flat before the overflow row. */
const COMMUNITY_NAV_LIMIT = 10

const GEO_TABS: { key: TabKey; label: string; icon: string }[] = [
  { key: 'city', label: 'City', icon: 'home' },
  { key: 'county', label: 'County', icon: 'building' },
  { key: 'state', label: 'State', icon: 'flag' },
  { key: 'federal', label: 'Federal', icon: 'landmark' },
  { key: 'unified', label: 'Unified', icon: 'globe' },
]

/**
 * Resources — links to the other live Empowered Vote products. Inform tools use
 * the symbol from each product's logo on empowered.vote (/icons/*-logo-lg-*.svg;
 * Compass from /brand/compass/), cropped square with the wordmark dropped, in
 * its own light and dark variant. Those beat the products' 32px favicons, which
 * render faint at 20px — Compass's thin outline especially. The Connect tools
 * use bundled symbols too — see CONNECT_TOOLS for why.
 *
 * Split into two groups by product family:
 *  - Inform Tools: help someone learn about candidates/issues/spending
 *  - Connect Tools: places to actually talk with other people
 * Kept as flat data arrays (not nested under one "resources" list) so a new
 * Connect tool (Civic Listening, debate tools, etc.) is just one more object
 * appended to CONNECT_TOOLS — no component changes needed.
 */
interface ResourceLinkDef {
  key: string
  label: string
  href: string
  logoLight: string
  logoDark: string
}

const INFORM_TOOLS: ResourceLinkDef[] = [
  {
    key: 'essentials',
    label: 'Essentials',
    href: 'https://essentials.empowered.vote/',
    logoLight: essentialsIconLight,
    logoDark: essentialsIconDark,
  },
  {
    key: 'compass',
    label: 'Issue Alignment Compass',
    href: 'https://compass.empowered.vote/',
    logoLight: compassIconLight,
    logoDark: compassIconDark,
  },
  {
    key: 'readrank',
    label: 'Read & Rank',
    href: 'https://readrank.empowered.vote/',
    logoLight: readRankIconLight,
    logoDark: readRankIconDark,
  },
  {
    key: 'treasury',
    label: 'Treasury Tracker',
    href: 'https://treasurytracker.empowered.vote/',
    logoLight: treasuryIconLight,
    logoDark: treasuryIconDark,
  },
  {
    key: 'trivia',
    label: 'Civic Trivia Championship',
    href: 'https://ctc.empowered.vote/',
    logoLight: triviaIconLight,
    logoDark: triviaIconDark,
  },
]

interface ConnectToolDef extends ResourceLinkDef {
  /** True only for the app the user is already inside of. */
  isCurrent?: boolean
  /** Preserves this item's pre-existing same-tab behavior from the header link it replaced. */
  sameTab?: boolean
}

/**
 * The two Connect tools use their own symbols, bundled here, not a fetched favicon:
 * Civic Spaces' favicon is the Empowered Vote mark, and fc.empowered.vote/favicon-32.png
 * serves the SPA's HTML (a broken image). Drawn in the Inform tools' flat style —
 * solid shapes, EV yellow and coral accents — in the bluer range Chris asked for:
 * #1464A8 on light, #4FA3E3 on dark. Civic Spaces is the exception since 2026-10-13:
 * it matches the header mark (CivicSpacesMark) — teal pin (#00657C / #59B0C4 dark),
 * EV yellow bubble, teal dots.
 *   Civic Spaces         a place pin holding a speech bubble: talk about where you live
 *   Focused Communities  three people under a "#" topic tag: a community per issue
 */
const CONNECT_TOOLS: ConnectToolDef[] = [
  {
    key: 'civic-spaces',
    label: 'Civic Spaces',
    href: 'https://civicspaces.empowered.vote/',
    logoLight: civicSpacesLight,
    logoDark: civicSpacesDark,
    isCurrent: true,
  },
  {
    key: 'focused-communities',
    label: 'Focused Communities',
    href: 'https://fc.empowered.vote/',
    logoLight: focusedCommunitiesLight,
    logoDark: focusedCommunitiesDark,
    sameTab: true,
  },
  // Future Connect tools (Civic Listening, debate tools, ...) — add here.
]

/** The mockup's playful icons for the rail's rows. Anything not listed keeps its line icon. */
const NAV_EMOJI: Record<string, string> = {
  home: '🏠',
  building: '🏢',
  flag: '🚩',
  landmark: '🏛️',
  globe: '🌐',
  // a community: not an emoji — it carries its own icon_url, or the community glyph.
  friends: '👥',
  directory: '🔍',
  shield: '🛡️',
}

/**
 * 🔴 There is no brand-icon table any more (Phase 20). The volunteer row used to wear
 * Empowered.vote's favicon from a hardcoded map keyed on the tab name; a community's
 * mark is `communities.icon_url`, a row value, so the second community gets one the
 * same way the first does — by being given one, not by being named here.
 */

function NavIcon({ type }: { type: string }) {
  const common = {
    xmlns: 'http://www.w3.org/2000/svg',
    className: 'h-5 w-5 flex-shrink-0',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    'aria-hidden': true,
  } as const

  switch (type) {
    case 'home':
      return (
        <svg {...common}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 11.5 12 4l9 7.5M5 10v9a1 1 0 001 1h4v-6h4v6h4a1 1 0 001-1v-9" />
        </svg>
      )
    case 'building':
      return (
        <svg {...common}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 21V6l8-3 8 3v15M4 21h16M9 21v-4h6v4M9 10h.01M9 14h.01M15 10h.01M15 14h.01" />
        </svg>
      )
    case 'flag':
      return (
        <svg {...common}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 21V4m0 1c2-1.2 4-1.2 6 0s4 1.2 6 0V13c-2 1.2-4 1.2-6 0s-4-1.2-6 0" />
        </svg>
      )
    case 'landmark':
      return (
        <svg {...common}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 21h18M4 21V10m4 11V10m4 11V10m4 11V10m4 11V10M2 10l10-6 10 6" />
        </svg>
      )
    case 'globe':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 12h18M12 3a14 14 0 010 18 14 14 0 010-18z" />
        </svg>
      )
    case 'community':
      /**
       * A community with no mark of its own: a small group of people.
       *
       * 🔴 Deliberately generic — chrome, not a stand-in logo. A drawn glyph beside
       * "Braver Angels" must not read as Braver Angels' own mark. It was the
       * volunteer heart, which beside a group's name reads as "liked".
       */
      return (
        <svg {...common}>
          <circle cx="9" cy="9" r="3" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M3.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M16 6.2a3 3 0 010 5.6M17.5 14.4c1.7.7 2.9 2.4 2.9 4.6" />
        </svg>
      )
    case 'friends':
      return (
        <svg {...common}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.36-1.86M17 20H7m10 0v-2c0-.66-.13-1.28-.36-1.86M7 20H2v-2a3 3 0 015.36-1.86M7 20v-2c0-.66.13-1.28.36-1.86m0 0a5 5 0 019.28 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
        </svg>
      )
    case 'directory':
      return (
        <svg {...common}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
        </svg>
      )
    case 'shield':
      return (
        <svg {...common}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75m-3-7.036A11.96 11.96 0 013.6 6 11.99 11.99 0 003 9.75c0 5.59 3.82 10.29 9 11.62 5.18-1.33 9-6.03 9-11.62 0-1.31-.21-2.57-.6-3.75h-.15c-3.2 0-6.1-1.25-8.25-3.285z" />
        </svg>
      )
    case 'chevron-down':
      return (
        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
        </svg>
      )
    case 'check-circle':
      return (
        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.5l2 2 4-4.5" />
        </svg>
      )
    default:
      return null
  }
}

function NavItem({
  icon,
  label,
  isActive,
  onClick,
  accent = false,
  tabKey,
}: {
  icon: string
  label: string
  isActive: boolean
  onClick: () => void
  /** Yellow highlight for the selected civic space, vs. the default brand highlight elsewhere */
  accent?: boolean
  /**
   * 🔴 The civic-space rows only, and it is there so a CHECK can find a tab
   * without knowing its name. City and County render their RESOLVED names
   * ("Asheville", "Buncombe County"), which is right on screen and useless to a
   * script: a check that matched them would be asserting about the fixture's
   * city rather than about the City tab, and would go red the day the fixture
   * moves. `check-place-entry.mjs` walks City and Federal on both views, so it
   * needs a handle that does not depend on where the place is. Rows that are not
   * a civic space pass nothing and carry no attribute.
   */
  tabKey?: string
}) {
  const collapsed = useContext(RailCollapsedContext)
  return (
    <button
      type="button"
      onClick={onClick}
      data-nav-tab={tabKey}
      aria-current={isActive ? 'true' : undefined}
      title={collapsed ? label : undefined}
      className={[
        rowLayout(collapsed),
        isActive
          ? accent
            ? 'bg-yellow-400 dark:bg-yellow-400 text-gray-900 dark:text-gray-900 font-semibold'
            : 'bg-brand-muted dark:bg-gray-800 text-brand dark:text-brand-light font-semibold'
          : 'text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-200',
      ].join(' ')}
    >
      {NAV_EMOJI[icon] ? (
        <Emoji symbol={NAV_EMOJI[icon]} className="w-5 text-[17px]" />
      ) : (
        <NavIcon type={icon} />
      )}
      <span className={collapsed ? 'sr-only' : 'min-w-0 [overflow-wrap:anywhere]'}>{label}</span>
    </button>
  )
}

/**
 * Each civic space is named for the place, not the level: "Asheville",
 * "Buncombe County", "North Carolina", "United States", and "Unified" as is.
 * See `useSliceNavLabel`. Extracted as its own component so the hook runs once
 * per row, unconditionally, per React's rules of hooks.
 */
function GeoNavItem({
  tab,
  slice,
  isActive,
  onClick,
}: {
  tab: { key: TabKey; label: string; icon: string }
  slice: SliceInfo
  isActive: boolean
  onClick: () => void
}) {
  const label = useSliceNavLabel(slice, tab.label)

  return (
    <NavItem
      icon={tab.icon}
      label={label}
      isActive={isActive}
      onClick={onClick}
      accent
      tabKey={tab.key}
    />
  )
}

/**
 * One community in the rail.
 *
 * 🔴 THE LABEL IS THE ROW'S `name`, never a literal. That is the whole of the
 * "Volunteer team" → "EV Volunteer Team" rename, and `check:write-access` 92 fails
 * if a community name reappears as a string in `src/`.
 *
 * 🔴 A NULL `iconUrl` IS THE COMMON CASE, not a failure. Braver Angels ships with no
 * mark — their brand guide forbids lifting it out of their lockup, and Chris is
 * seeking written permission — so this renders the generic community glyph: no
 * broken image, no blank box reserved for something that is not coming, and the row
 * stays aligned with Friends and Member Directory beneath it.
 */
function CommunityNavItem({
  community,
  isActive,
  onClick,
}: {
  community: CommunityInfo
  isActive: boolean
  onClick: () => void
}) {
  const collapsed = useContext(RailCollapsedContext)
  return (
    <button
      type="button"
      onClick={onClick}
      /* The same handle every civic-space row carries, so a check can find a
         community without knowing its name — and the key is the community's ID,
         because two communities may share a display name. */
      data-nav-tab={communityTabKey(community.id)}
      aria-current={isActive ? 'true' : undefined}
      title={collapsed ? community.name : undefined}
      className={[
        rowLayout(collapsed),
        isActive
          ? 'bg-yellow-400 dark:bg-yellow-400 text-gray-900 dark:text-gray-900 font-semibold'
          : 'text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-200',
      ].join(' ')}
    >
      {community.iconUrl ? (
        <img
          src={community.iconUrl}
          alt=""
          aria-hidden="true"
          onError={hideBrokenIcon}
          className="h-5 w-5 flex-shrink-0 rounded object-contain"
        />
      ) : (
        <NavIcon type="community" />
      )}
      <span className={collapsed ? 'sr-only' : 'min-w-0 [overflow-wrap:anywhere]'}>{community.name}</span>
    </button>
  )
}

/**
 * These favicons are fetched from each product's live site, so a path change
 * there would otherwise render a broken-image glyph in the rail. Hide the
 * image rather than remove it, so the row's text stays aligned with its
 * siblings.
 */
function hideBrokenIcon(e: React.SyntheticEvent<HTMLImageElement>) {
  e.currentTarget.style.visibility = 'hidden'
}

function ResourceRow({ item, theme }: { item: ResourceLinkDef; theme: 'light' | 'dark' }) {
  const collapsed = useContext(RailCollapsedContext)
  return (
    <a
      href={item.href}
      target="_blank"
      rel="noopener noreferrer"
      title={collapsed ? item.label : undefined}
      className={`${rowLayout(collapsed)} text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-200`}
    >
      <img
        src={theme === 'dark' ? item.logoDark : item.logoLight}
        alt=""
        aria-hidden="true"
        loading="lazy"
        onError={hideBrokenIcon}
        className="h-5 w-5 flex-shrink-0 rounded"
      />
      <span className={collapsed ? 'sr-only' : 'flex-1 truncate'}>{item.label}</span>
    </a>
  )
}

/**
 * A Connect tool row — same shape as ResourceRow, plus a "Current" state for
 * whichever Connect tool the user is already inside of (rendered as a
 * non-navigating, aria-current row instead of a link, since clicking it
 * would just reload the same app).
 */
function ConnectToolRow({ item, theme }: { item: ConnectToolDef; theme: 'light' | 'dark' }) {
  const collapsed = useContext(RailCollapsedContext)
  const inner = (
    <>
      <img
        src={theme === 'dark' ? item.logoDark : item.logoLight}
        alt=""
        aria-hidden="true"
        loading="lazy"
        onError={hideBrokenIcon}
        className="h-5 w-5 flex-shrink-0 rounded"
      />
      <span className={collapsed ? 'sr-only' : 'flex-1 truncate'}>{item.label}</span>
      {item.isCurrent && (
        <span className={collapsed ? 'sr-only' : 'flex-shrink-0 text-blue-600 dark:text-blue-300'} title="You're here">
          <NavIcon type="check-circle" />
          <span className="sr-only">(current)</span>
        </span>
      )}
    </>
  )

  if (item.isCurrent) {
    return (
      <div
        aria-current="page"
        title={collapsed ? `${item.label} (you're here)` : undefined}
        className={`${rowLayout(collapsed)} font-semibold bg-blue-50 text-blue-700 dark:bg-blue-400/10 dark:text-blue-300 cursor-default`}
      >
        {inner}
      </div>
    )
  }

  return (
    <a
      href={item.href}
      {...(item.sameTab ? {} : { target: '_blank', rel: 'noopener noreferrer' })}
      title={collapsed ? item.label : undefined}
      className={`${rowLayout(collapsed)} text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-200`}
    >
      {inner}
    </a>
  )
}

type ToolGroupAccent = 'yellow' | 'blue'

const TOOL_GROUP_ACCENT: Record<ToolGroupAccent, { chip: string; border: string }> = {
  yellow: {
    chip: 'bg-yellow-50 text-yellow-700 border-yellow-200 dark:bg-yellow-400/10 dark:text-yellow-300 dark:border-yellow-400/20',
    border: 'border-yellow-300/70 dark:border-yellow-400/25',
  },
  blue: {
    chip: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-400/10 dark:text-blue-300 dark:border-blue-400/20',
    border: 'border-blue-300/70 dark:border-blue-400/25',
  },
}

/**
 * Collapsible tool group with a color-coded label chip and a matching subtle
 * left border — the only color in the group; rows themselves stay neutral so
 * the sidebar isn't dominated by color, just clearly sectioned by it.
 */
function ToolGroup({
  label,
  accent,
  isOpen,
  onToggle,
  children,
}: {
  label: string
  accent: ToolGroupAccent
  isOpen: boolean
  onToggle: () => void
  children: React.ReactNode
}) {
  const classes = TOOL_GROUP_ACCENT[accent]
  const collapsed = useContext(RailCollapsedContext)
  // Collapsed, the chip does not fit and a group toggle would have nothing to label,
  // so the tools always show, as icons under a divider in the group's accent colour.
  if (collapsed) {
    return (
      <div role="group" aria-label={label} className={`flex flex-col gap-1.5 border-t-2 pt-4 ${classes.border}`}>
        {children}
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-1.5 border-t border-gray-100 dark:border-gray-800 pt-5">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        className="flex items-center justify-between px-3 pb-1 group"
      >
        <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${classes.chip}`}>
          {label}
        </span>
        <span className="text-gray-500 dark:text-gray-400 group-hover:text-gray-600 dark:group-hover:text-gray-300">
          <span className={isOpen ? 'block transition-transform' : 'block -rotate-90 transition-transform'}>
            <NavIcon type="chevron-down" />
          </span>
        </span>
      </button>
      {isOpen && (
        <div className={`flex flex-col gap-1.5 ml-3 border-l-2 pl-2 ${classes.border}`}>
          {children}
        </div>
      )}
    </div>
  )
}

function NavSidebarContent({
  activeTab,
  onTabChange,
  slices,
  communities,
  isModerator,
  isAuthenticated = true,
  isVisitingPlace = false,
  activePanel,
  onTogglePanel,
  onOpenModQueue,
  theme,
}: Omit<NavSidebarProps, 'variant'>) {
  const [informOpen, setInformOpen] = useState(true)
  const [connectOpen, setConnectOpen] = useState(true)
  const [showAllCommunities, setShowAllCommunities] = useState(false)
  const visibleGeoTabs = GEO_TABS.filter((tab) => !!slices[tab.key as SliceType])
  // Friends and the Member Directory both need a session; Moderation already
  // needed one by way of isModerator. With none of the three and no community,
  // the group has nothing in it and its divider would be a rule under nothing.
  const showCommunity = communities.length > 0 || isAuthenticated
  /**
   * 🔴 The ACTIVE community is always shown, however far down the list it sits.
   * Without this, a member on their eleventh community sees no row for the tab they
   * are on and no `aria-current` anywhere in the rail — the navigation cannot show
   * where they are.
   */
  const activeCommunityId = parseCommunityTab(activeTab)
  const shownCommunities = showAllCommunities
    ? communities
    : (() => {
        const head = communities.slice(0, COMMUNITY_NAV_LIMIT)
        if (!activeCommunityId || head.some((c) => c.id === activeCommunityId)) return head
        const active = communities.find((c) => c.id === activeCommunityId)
        return active ? [...head.slice(0, COMMUNITY_NAV_LIMIT - 1), active] : head
      })()
  const overflowCommunities = communities.slice(COMMUNITY_NAV_LIMIT)

  return (
    <>
      <div className="flex flex-col gap-1.5">
        {/* 🔴 D-10: never show someone a place as if it were already theirs. */}
        <SectionLabel>{isVisitingPlace ? 'Civic Spaces Here' : 'Your Civic Spaces'}</SectionLabel>
        {visibleGeoTabs.map((tab) => (
          <GeoNavItem
            key={tab.key}
            tab={tab}
            slice={slices[tab.key as SliceType]!}
            isActive={activeTab === tab.key}
            onClick={() => onTabChange(tab.key)}
          />
        ))}
      </div>

      {showCommunity && (
      <div className="flex flex-col gap-1.5 border-t border-gray-100 dark:border-gray-800 pt-5">
        <SectionLabel>Community</SectionLabel>
        {shownCommunities.map((community) => (
          <CommunityNavItem
            key={community.id}
            community={community}
            isActive={activeTab === communityTabKey(community.id)}
            onClick={() => onTabChange(communityTabKey(community.id))}
          />
        ))}
        {/* 🔴 The overflow exists from the first version, not after someone has
            forty. A flat list to ten, then one row that opens the rest — which is
            the same row type, so nothing about the list below is a special case. */}
        {overflowCommunities.length > 0 && (
          <NavItem
            icon="directory"
            label={showAllCommunities ? 'Show fewer' : `See all ${communities.length}`}
            isActive={false}
            onClick={() => setShowAllCommunities((v) => !v)}
          />
        )}
        {isAuthenticated && (
          <>
            <NavItem
              icon="friends"
              label="Friends"
              isActive={activePanel === 'friends'}
              onClick={() => onTogglePanel('friends')}
            />
            <NavItem
              icon="directory"
              label="Member Directory"
              isActive={activePanel === 'directory'}
              onClick={() => onTogglePanel('directory')}
            />
          </>
        )}
        {isModerator && (
          <NavItem
            icon="shield"
            label="Moderation Queue"
            isActive={false}
            onClick={onOpenModQueue}
          />
        )}
      </div>
      )}

      <ToolGroup label="Inform Tools" accent="yellow" isOpen={informOpen} onToggle={() => setInformOpen((v) => !v)}>
        {INFORM_TOOLS.map((item) => (
          <ResourceRow key={item.key} item={item} theme={theme} />
        ))}
      </ToolGroup>

      <ToolGroup label="Connect Tools" accent="blue" isOpen={connectOpen} onToggle={() => setConnectOpen((v) => !v)}>
        {CONNECT_TOOLS.map((item) => (
          <ConnectToolRow key={item.key} item={item} theme={theme} />
        ))}
      </ToolGroup>
    </>
  )
}

/**
 * Left navigation rail — pinned on desktop (lg+), otherwise rendered inside
 * a slide-over drawer opened from the mobile/tablet menu button (AppShell
 * owns the drawer chrome; this component supplies the content either way).
 */
export default function NavSidebar({ variant = 'pinned', collapsed = false, onToggleCollapsed, ...props }: NavSidebarProps) {
  if (variant === 'drawer') {
    return (
      <nav className="flex flex-col gap-6 p-4 overflow-y-auto contain-paint h-full scrollbar-thin" aria-label="Civic space navigation">
        <NavSidebarContent {...props} />
      </nav>
    )
  }

  return (
    <nav
      className={`hidden lg:flex h-full flex-col rounded-2xl border border-gray-200/60 dark:border-white/[0.06] bg-white dark:bg-gray-900 shadow-sm overflow-y-auto overflow-x-hidden contain-paint scrollbar-thin ${
        collapsed ? 'gap-4 p-2' : 'gap-6 p-4'
      }`}
      aria-label="Civic space navigation"
    >
      {/* The toggle sits in the rail's top corner; the negative bottom margin keeps the
          first section where it was before the toggle existed. */}
      {onToggleCollapsed && (
        <div className={collapsed ? 'flex justify-center' : 'flex justify-end -mt-2 -mr-2 -mb-6'}>
          <PanelToggle side="left" collapsed={collapsed} onToggle={onToggleCollapsed} label="navigation" />
        </div>
      )}
      <RailCollapsedContext.Provider value={collapsed}>
        <NavSidebarContent {...props} />
      </RailCollapsedContext.Provider>
    </nav>
  )
}
