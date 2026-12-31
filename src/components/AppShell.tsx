import { useState, useRef, useEffect, useCallback, useMemo, createRef } from 'react'
import { useRoute, useLocation } from 'wouter'
import { toast } from 'sonner'
import type React from 'react'
import { useAuth } from '../hooks/useAuth'
import { isSyntheticUserId } from '../lib/devMockData'
import { useAllSlices } from '../hooks/useAllSlices'
import { useEnsureSlices } from '../hooks/useEnsureSlices'
import { useNotificationRouting } from '../hooks/useNotificationRouting'
import { useIsModerator } from '../hooks/useModQueue'
import { useHeroBanner } from '../hooks/useHeroBanner'
import { useJurisdictionName, useSliceNavLabel } from '../hooks/useJurisdictionName'
import { useSiblingSlices, type SiblingSlice } from '../hooks/useSiblingSlices'
import { useRepresentatives } from '../hooks/useRepresentatives'
import { usePlaceRepresentatives } from '../hooks/usePlaceRepresentatives'
import { useCompassData } from '../hooks/useCompassData'
import { useNextElection, useUpcomingElections, useRacesForArea, electionAreaFor, type NextElection } from '../hooks/useNextElection'
import { useRaceMedia } from '../hooks/useRaceMedia'
import { joinMediaToRaces } from '../lib/raceMedia'
import { racesForLevel } from '../lib/races'
import { useUpcomingMeetings } from '../hooks/useUpcomingMeetings'
import { UpcomingEventsWidget } from './widgets/UpcomingEventsWidget'
import { forecastUrlFor } from '../lib/forecastLink'
import { stateAbbrevFromGeoid } from '../lib/stateAbbrev'
import { usePopulation } from '../hooks/usePopulation'
import { useCurrentWeather } from '../hooks/useCurrentWeather'
import { useTheme } from '../hooks/useTheme'
import SliceTabBar from './SliceTabBar'
import LocationPrompt from './LocationPrompt'
import { WelcomeScreenV2 } from './WelcomeScreenV2'
import { PlaceStrip, HomeLocationCard } from './PlaceStrip'
import { VolunteerHub } from './VolunteerHub'
import { ReadOnlyNotice } from './ReadOnlyNotice'
import {
  readViewedPlace,
  writeViewedPlace,
  placeSentinelId,
  isPlaceSentinelId,
  destinationForPublicPost,
  readViewedNationalSpace,
  writeViewedNationalSpace,
} from '../lib/viewedPlace'
import type { PlacelessSliceType } from '../lib/viewedPlace'
import { useOwnPlace } from '../hooks/useOwnPlace'
import { useWriteRefused } from '../hooks/useWriteRefused'
import { useProfile } from '../hooks/useProfile'
import type { ResolvedPlace } from '../lib/placeResolve'
import SliceFeedPanel, { type FeedPanelHandle } from './SliceFeedPanel'
import { FeedTabs, FeedSearch, PostButton, ForumViewTabs, FORUM_VIEW_PANEL_ID, type SortMode, type ForumView } from './FeedTabs'
import { ExploreView } from './explore/ExploreView'
import { WhatsNewCard } from './explore/WhatsNewCard'
import { readDrafts, writeDraft, writeResume, type ExploreDraft } from './explore/exploreStorage'
import { canPostDraft, parseDraftKey, racesAreaFor, type CompassLevelFlags } from '../lib/exploreComposition'
import { whyNoWrite, writeGate, canReadConversationsIn, placeKey, isSameJurisdiction, type ViewedSlice, type NoWriteReason } from '../lib/writeAccess'
import { HeroBanner } from './HeroBanner'
import FriendsList from './FriendsList'
import MemberDirectory from './MemberDirectory'
import NotificationBell from './NotificationBell'
import ModeratorQueue from './ModeratorQueue'
import { Sidebar } from './Sidebar'
import { SidebarMobile } from './SidebarMobile'
import NavSidebar from './NavSidebar'
import { PanelToggle, usePersistedCollapse } from './PanelToggle'
import { ThemeToggle } from './ThemeToggle'
import { ProfileMenu } from './ProfileMenu'
import { SliceSelector } from './SliceSelector'
import { CivicSpacesMark } from './CivicSpacesMark'
import type { TabKey, GeoTabKey, SliceType, SliceInfo, CommunityInfo } from '../types/database'
import { parseCommunityTab, isCommunityTab } from '../lib/communityTabs'
import { useCommunities } from '../hooks/useCommunities'
import CommunityManage from './CommunityManage'
import CommunityGovernance from './CommunityGovernance'
import type { ExploreTopic } from '../types/explore'
import type { ComponentProps } from 'react'

/**
 * The location banner for the active slice: hero image, name, member counts, and the
 * civic facts row. The slice switcher is not here — it sits in the feed header
 * (ActiveSliceSelector); both read the same cached useSiblingSlices query.
 *
 * 🔴 Rendered ONLY for the active tab. All six feed panels are mounted at once, so
 * useSiblingSlices inside a panel would fire six times on load — the landmine in
 * CLAUDE.md.
 */
function ActiveHeroBanner({
  slice,
  fallbackName,
  communityIconUrl = null,
  viewingSliceId,
  nextElection,
  isSampleData,
}: {
  slice: SliceInfo
  fallbackName: string
  /** The open community's mark, where it has one. Null on every geographic tab. */
  communityIconUrl?: string | null
  /** The shard on screen — the member's own, or a sibling they are browsing read-only. */
  viewingSliceId: string
  nextElection: NextElection | null | undefined
  /** Passed down, not read here: useAuth is not a context, so a second call would be a
      second session poll that can redirect to login. AppShell already holds the id. */
  isSampleData: boolean
}) {
  const hero = useHeroBanner(slice)
  const displayName = useJurisdictionName(slice, fallbackName)
  const population = usePopulation(slice.sliceType, slice.geoid)
  const weather = useCurrentWeather(slice.sliceType, slice.geoid)
  const { siblings } = useSiblingSlices(
    slice.sliceType,
    slice.geoid,
    slice.id,
    slice.siblingIndex,
    slice.memberCount,
  )

  // A DB photo_url is an explicit per-slice override and wins outright. Its
  // provenance is unknown, so it carries no credit — whoever sets one owns the
  // licensing for it. Everything else comes from the hook with a credit attached.
  //
  // The `undefined` case must survive: it means "still resolving", and HeroBanner
  // uses it to hold the gradient rather than flash a fallback photo it will replace.
  const photoUrl = slice.photoUrl ?? (hero === undefined ? undefined : (hero?.url ?? null))
  const credit = slice.photoUrl ? null : (hero?.credit ?? null)
  // The focus belongs to the shared-library crop, so an override photo never inherits it.
  const photoFocus = slice.photoUrl ? null : (hero?.focus ?? null)

  // Counts come straight from slices.current_member_count (trigger-maintained). Only
  // the shard on screen: a jurisdiction-wide total read as an unexplained second count
  // ("23 across United States of America") and was dropped from the banner.
  const viewing = siblings.find((s) => s.id === viewingSliceId)
  const memberCount = viewing?.memberCount ?? slice.memberCount

  // useJurisdictionName hands back the tab label when it cannot resolve a real name.
  const resolvedName = displayName !== fallbackName ? displayName : null

  return (
    <HeroBanner
      sliceType={slice.sliceType}
      geoid={slice.geoid}
      sliceName={displayName}
      communityIconUrl={communityIconUrl}
      levelLabel={fallbackName}
      memberCount={memberCount}
      population={population}
      isSampleData={isSampleData}
      weather={weather}
      nextElection={nextElection}
      forecastUrl={forecastUrlFor(slice.sliceType, slice.geoid, resolvedName)}
      photoUrl={photoUrl}
      credit={credit}
      photoFocus={photoFocus}
    />
  )
}

/**
 * The sibling-slice switcher for one slice, in the feed header.
 *
 * 🔴 Rendered ONLY for the active tab. All six feed panels are mounted at once,
 * so putting useSiblingSlices inside the panel itself would fire it six times on
 * load — the landmine in CLAUDE.md. Gating on isActive keeps it to one, and it
 * shares its cached query with ActiveHeroBanner's.
 */
function ActiveSliceSelector({
  slice,
  fallbackName,
  viewingSliceId,
  onSelect,
}: {
  slice: SliceInfo
  fallbackName: string
  viewingSliceId: string
  onSelect: (sibling: SiblingSlice) => void
}) {
  const { siblings, isLoading, isError } = useSiblingSlices(
    slice.sliceType,
    slice.geoid,
    slice.id,
    slice.siblingIndex,
    slice.memberCount,
  )
  const locationName = useJurisdictionName(slice, fallbackName)

  return (
    <SliceSelector
      locationName={locationName}
      ownSliceId={slice.id}
      ownSiblingIndex={slice.siblingIndex}
      viewingSliceId={viewingSliceId}
      siblings={siblings}
      isLoading={isLoading}
      isError={isError}
      onSelect={(id) => {
        const picked = siblings.find((sib) => sib.id === id)
        if (picked) onSelect(picked)
      }}
    />
  )
}

/** The feed search, placeholder "Search Asheville…". Rendered in the header (md+) and the tab bar (phones). */
function ActiveFeedSearch({
  slice,
  fallbackName,
  value,
  onChange,
  className,
}: {
  slice: SliceInfo
  fallbackName: string
  value: string
  onChange: (value: string) => void
  className?: string
}) {
  const name = useJurisdictionName(slice, fallbackName)
  return <FeedSearch value={value} onChange={onChange} placeholder={`Search loaded posts in ${name}…`} className={className} />
}

/**
 * Upcoming events for the active tab: that area's elections, plus — on a city tab —
 * the city's scheduled public meetings. Both queries are shared with (or as cheap as)
 * the banner's, and this renders once, for the active tab only.
 */
/**
 * A forum panel with its place named, for the composer ("Posting to Asheville") and the
 * thread ("Conversation in Asheville"). The lookup runs once per tab here, the same
 * per-row shape NavSidebar's GeoNavItem uses — never inside the panel, which is
 * mounted six times. null while the name is still the generic tab label.
 */
function NamedFeedPanel({
  slice,
  fallbackName,
  ...props
}: { slice: SliceInfo; fallbackName?: string } & ComponentProps<typeof SliceFeedPanel>) {
  // A community passes its own name; a geographic slice has a level label.
  const fallback = fallbackName ?? levelLabelFor(slice.sliceType)
  const name = useSliceNavLabel(slice, fallback)
  return <SliceFeedPanel {...props} sliceType={slice.sliceType} placeName={name !== fallback ? name : null} />
}

function ActiveEventsWidget({
  slice,
  fallbackName,
  stateSlice,
  userId,
}: {
  slice: SliceInfo
  fallbackName: string
  stateSlice: SliceInfo | undefined
  userId: string | null
}) {
  const name = useJurisdictionName(slice, fallbackName)
  const { elections, isLoading: electionsLoading } = useUpcomingElections(electionAreaFor(slice, stateSlice), userId)
  // The meetings API is keyed by city name + state, so only a city whose name resolved.
  const city = slice.sliceType === 'city' && name !== fallbackName ? name : null
  const { meetings, isLoading: meetingsLoading } = useUpcomingMeetings(city, city ? stateAbbrevFromGeoid(slice.geoid) : null)
  if (slice.sliceType === 'volunteer' || slice.sliceType === 'community') return null
  return (
    <UpcomingEventsWidget
      placeName={name}
      elections={elections}
      meetings={meetings}
      isLoading={electionsLoading || meetingsLoading}
    />
  )
}

/**
 * Preference order for the photo the featured card borrows. Place slices only — Unified
 * is not a place and has no banner of its own.
 */
const PHOTO_SLICE_ORDER: SliceType[] = ['city', 'county', 'state', 'federal']

/**
 * 🔴 Tabs that are not a place, and therefore have nothing to borrow a place photo FOR.
 *
 * Federal and Unified are keyed on the slice type alone and have no geoid of their own
 * (`PLACELESS` in exploreComposition.ts). Before this set existed, `photoSliceFor` walked
 * PHOTO_SLICE_ORDER on those tabs too and handed the featured card the member's CITY
 * photograph — so "Where should the United States be involved abroad?" and "What is
 * happening where you live that the rest of the world is missing?" were illustrated with
 * an Asheville skyline, under a hero banner of the Capitol and of the Earth from orbit.
 *
 * 🔴 It is invisible on `?dev=1&place=bloomington`, which is why it survived 16-04 and
 * nearly survived this plan: Bloomington's shared-library banner carries no credit, and
 * `featuredPhoto` below requires `hero.credit`, so the borrow silently produced null
 * there. Asheville's banner IS credited, so the bug only shows on the default fixture.
 *
 * State is deliberately NOT in this set. A state IS a place, and borrowing a city
 * photograph from inside that state for a statewide question is a design call rather
 * than a mismatch — 16-04 said so and nothing here contradicts it.
 */
function isPlacelessTab(tab: TabKey): boolean {
  return tab === 'federal' || tab === 'unified' || isCommunityTab(tab)
}

/**
 * The featured card borrows a credited place photo, but never the one `HeroBanner` is
 * already showing directly above it — that is always `slices[activeTab]`.
 *
 * Returns null when the member has no other place slice to borrow from, and the card
 * falls back to the drawn street. The first branch is a leftover from when the caller
 * passed the member's HOME slice, which could differ from the tab; now that Explore
 * follows the tab, `currentSlice.sliceType === activeTab` always, so it never fires and
 * the loop does the work — which is the behaviour wanted either way.
 */
function photoSliceFor(
  slices: Partial<Record<SliceType, SliceInfo>>,
  currentSlice: SliceInfo,
  activeTab: TabKey,
): SliceInfo | null {
  if (isPlacelessTab(activeTab)) return null
  if (currentSlice.sliceType !== activeTab) return currentSlice
  for (const key of PHOTO_SLICE_ORDER) {
    const candidate = slices[key]
    if (candidate && candidate.sliceType !== activeTab) return candidate
  }
  return null
}

/**
 * Explore, bound to the ACTIVE TAB — the State tab shows State's Explore, and a topic
 * opened there starts its conversation in the State community. Rendered once (not per
 * panel), so its name and meetings lookups run once and share the sidebar's cache.
 *
 * It used to bind to homeSlice, the member's most local space, which pinned every draft
 * to one community. That pinning was deliberate — a draft must not land in whichever
 * shard happens to be showing — and it is preserved by the draft KEY instead: a draft is
 * `(sliceType, geoid, topicId)` and canPostDraft() re-checks it at post time.
 */
function ActiveExplore({
  activeSlice,
  slices,
  onScreenSlices,
  photoSlice,
  stateSlice,
  userId,
  isAuthenticated,
  loginUrl,
  destinationEnabled,
  answeredCompassTopicIds,
  compassLevelFlags,
  isViewOnly,
  noWriteReason,
  viewingSliceIndex,
  onReturnToOwnSlice,
  onStartConversation,
  onScrollTop,
  onGoToView,
  whatsNewInSidebar,
}: {
  /** The slice for the tab being shown. Explore follows the tab, not the home slice. */
  activeSlice: SliceInfo
  /**
   * 🔴 Every slice the MEMBER HOLDS — canPostDraft checks a stored draft key
   * against it, and ExploreView's draft migration and resume read it. Never the
   * place on screen: a draft must not become postable BECAUSE somebody is
   * looking at that place.
   */
  slices: Partial<Record<SliceType, SliceInfo>>
  /**
   * 🔴 What is ON SCREEN — the member's own slices, or a visited place. Only
   * `racesAreaFor` reads it: "which races are these" is a fact about the place,
   * and the endpoint is anonymous and keyed on (geoid, mtfcc). Pitfall 9 applied
   * to races — otherwise Portland's Explore shows YOUR House race.
   */
  onScreenSlices: Partial<Record<SliceType, SliceInfo>>
  /** Whose banner photo the featured card borrows, or null to use the illustration instead. */
  photoSlice: SliceInfo | null
  stateSlice: SliceInfo | undefined
  userId: string | null
  /** False for an observer. ExploreView gates its draft migration and resume on it. */
  isAuthenticated: boolean
  /** The real sign-in, for the signed-out notice's only control. */
  loginUrl?: string
  /**
   * 🔴 False for a visited place. A destination names a slice a conversation
   * would START in, and a `place:` sentinel is not a slice anyone can write to.
   * The gate already hides every write affordance; this stops the sentinel being
   * handed to one at all.
   */
  destinationEnabled: boolean
  /**
   * The VIEWING MEMBER's own answered Compass topics, and the catalog's level
   * flags. Both are resolved once in AppShell (useCompassData is hoisted there
   * for the same six-panels reason as useRepresentatives) and passed down.
   *
   * 🔴 Nothing aggregates. Locked decision 7: Compass ranks this member's
   * Explore topics against this member's own answers. No slice-wide view of
   * members' political answers is computed, stored or requested anywhere.
   */
  answeredCompassTopicIds: ReadonlySet<string>
  compassLevelFlags: ReadonlyMap<string, CompassLevelFlags>
  /**
   * 🔴 `activeIsViewOnly`, computed once in AppShell and handed to the feed too.
   * Not recomputed here: the feed and Explore disagreeing about the same shard is
   * how half a gate ships.
   */
  isViewOnly: boolean
  /** WHY not, for the notice's wording. Derived with it, never beside it. */
  noWriteReason: NoWriteReason | null
  /** The sibling on screen. The member's own index comes off activeSlice. */
  viewingSliceIndex: number | undefined
  /** Absent while visiting a place: there is no own shard to return to. 17-05 adds "Back to my spaces". */
  onReturnToOwnSlice?: () => void
  onStartConversation: (key: string, draft: ExploreDraft, destinationName: string | null, topic?: ExploreTopic) => void
  onScrollTop: () => void
  onGoToView: (view: ForumView) => void
  /** False while the right sidebar is collapsed, so "What's new" shows inline instead. */
  whatsNewInSidebar: boolean
}) {
  const label = levelLabelFor(activeSlice.sliceType)
  const name = useJurisdictionName(activeSlice, label)
  // Meetings are a city API and nothing else: only a resolved city name is a query it
  // accepts, so every other tab passes null and the agenda module simply has no source.
  const city = activeSlice.sliceType === 'city' && name !== label ? name : null
  const cityState = city ? stateAbbrevFromGeoid(activeSlice.geoid) : null
  const { meetings } = useUpcomingMeetings(city, cityState)
  // Same query (and cache) the events widget uses — the area's real election calendar.
  // 🔴 electionAreaFor, which DOES fall back to the state, and is right for "when is the
  // next election". "Which races are mine" is racesAreaFor and lands in 16-07. Never merge.
  const { elections } = useUpcomingElections(electionAreaFor(activeSlice, stateSlice), userId)
  /**
   * 🔴 racesAreaFor, NOT electionAreaFor — the member's most LOCAL area.
   *
   * The line above is right for "when is the next election" and wrong for
   * "which races are mine": a state-area query returns all nine of Indiana's US
   * House districts where the member has one, AND omits the statewide races
   * (North Carolina's state area has no US Senate race, California's has no
   * Governor). Federal geoid 'US' returns HTTP 500. racesAreaFor answers null
   * for a member with neither a city nor a county slice, and the reserved room
   * shows — which is the honest answer, because nine races a member cannot
   * choose between is worse than none.
   *
   * On City this is the same (geoid, mtfcc) the banner already asked about, so
   * React Query serves it from cache. On Federal and State it is ONE extra
   * request per member, deliberately, and it is the whole correctness fix.
   */
  const { elections: raceElections } = useRacesForArea(racesAreaFor(onScreenSlices), userId)
  const races = useMemo(
    () => ({
      federal: racesForLevel(raceElections, 'federal'),
      state: racesForLevel(raceElections, 'state'),
    }),
    [raceElections],
  )
  /**
   * One /api/meetings fetch for the whole published list, joined locally. The
   * per-race route would be one request per race. Not requested at all until
   * there is a race to join against.
   */
  const hasRaces = races.federal.length > 0 || races.state.length > 0
  const { media } = useRaceMedia(hasRaces)
  const raceMedia = useMemo(
    () => joinMediaToRaces(media, [...races.federal, ...races.state]),
    [media, races],
  )
  // Same hook and shared-bucket credits as the hero banner. A photo without a credit has
  // unknown provenance (a DB override, or nothing resolved), so it is not reused here.
  // Hooks cannot be conditional, so they always run against a real slice; the result is
  // only used when photoSlice says there is a photo worth borrowing.
  const photoSource = photoSlice ?? activeSlice
  const hero = useHeroBanner(photoSource)
  const photoName = useJurisdictionName(photoSource, levelLabelFor(photoSource.sliceType))
  const featuredPhoto = photoSlice && hero?.url && hero.credit && !photoSlice.photoUrl
    ? { url: hero.url, credit: hero.credit, alt: `${photoName}` }
    : null
  // Where a topic opened on THIS tab starts its conversation. The draft key carries the
  // same (sliceType, geoid), and AppShell re-checks it with canPostDraft before posting.
  const destination = useMemo(
    () => (destinationEnabled ? { sliceId: activeSlice.id, tab: activeSlice.sliceType as TabKey, name } : null),
    [destinationEnabled, activeSlice.id, activeSlice.sliceType, name],
  )
  return (
    <ExploreView
      sliceType={activeSlice.sliceType}
      geoid={activeSlice.geoid}
      /* 🔴 The SAME two values the meetings query above uses, not a second
         lookup: the agenda and the calendar must never disagree about which
         city this tab is. Fetch by name — the meetings API accepts nothing else
         — and attach by the geoid beside it, which resolveComposition rechecks. */
      city={city}
      stateAbbrev={cityState}
      /* 🔴 The SAME resolved name again, and null — never the tab label — while
         it is still resolving. `useJurisdictionName` answers the fallback
         ("City", "County") until its offline table lands, and a module that
         wrote "Welcome to City" would be worse than one that waited a frame.
         Same `name !== TAB_LABELS[tab]` idiom handleStartConversation uses. */
      placeName={name !== label ? name : null}
      destination={destination}
      /* 🔴 The real answer, never a hard-coded `true`. An observer reaches this
         path too now — the place they named renders the same Explore — and
         ExploreView gates its draft migration and resume on this. */
      isAuthenticated={isAuthenticated}
      loginUrl={loginUrl}
      isViewOnly={isViewOnly}
      noWriteReason={noWriteReason}
      viewingSliceIndex={viewingSliceIndex}
      ownSliceIndex={activeSlice.siblingIndex}
      onReturnToOwnSlice={onReturnToOwnSlice}
      slices={slices}
      meetings={meetings}
      elections={elections}
      races={races}
      raceMedia={raceMedia}
      answeredCompassTopicIds={answeredCompassTopicIds}
      compassLevelFlags={compassLevelFlags}
      onStartConversation={onStartConversation}
      onScrollTop={onScrollTop}
      whatsNewInSidebar={whatsNewInSidebar}
      featuredPhoto={featuredPhoto}
      onGoToView={onGoToView}
    />
  )
}

/**
 * A visited place, shaped as the `Partial<Record<SliceType, SliceInfo>>` the
 * whole shell already consumes — so tabs, the nav rail, the hero banner,
 * population, weather, elections, meetings and Explore all follow it with NO
 * change to any of them. That one substitution is the whole mechanism.
 *
 * 🔴 `id` is a `place:<type>:<geoid>` sentinel and is NEVER a `slices.id`. The
 * format, and the reasoning behind its shape, live in `src/lib/viewedPlace.ts`;
 * nothing else constructs or parses it.
 *
 * 🔴 `memberCount` is **null**, not 0. There is no row to count, and a zero
 * would be rendered — by `HeroBanner`'s fact chip and by `SliceTabBar`'s
 * active-tab subtitle — as "0 members in this slice" about a real jurisdiction.
 * The sentinel is the only thing here standing in for a row that may not exist.
 *
 * 🔴 `city` only when `place.city` is non-null. An unincorporated place gets
 * FOUR tabs, and that is an answer rather than a failure — ev-accounts says so
 * outright, and `?dev=1&place=arden` is the fixture for the member-side twin.
 *
 * `volunteer` is never here: it is role-gated and is never a visitor's.
 * `photoUrl: null` so `useHeroBanner` resolves the shared-library banner for the
 * geoid, exactly as it does for a member.
 */
/**
 * One level of a scope on screen: the viewer's OWN row where they hold it, else
 * a sentinel standing in for a slice row that may not exist.
 *
 * 🔴 Lifted out of `placeSlices` so `nationalSlices` cannot drift from it. The
 * rule it carries is load-bearing and was a bug once: handing back a sentinel
 * for a level the viewer already holds left `whyNoWrite` finding the sentinel
 * absent from `ownedSliceIds` while `placeKey(type, geoid)` WAS in
 * `ownedPlaceKeys`, so it took branch 4 and answered `sibling-shard` — about a
 * place the viewer lives in. A second copy of that rule is a second chance to
 * get it wrong.
 */
function sliceEntry(
  own: Partial<Record<SliceType, SliceInfo>>,
  sliceType: SliceType,
  geoid: string,
): SliceInfo {
  const mine = own[sliceType]
  if (mine && isSameJurisdiction(mine, sliceType, geoid)) return mine
  return {
    id: placeSentinelId(sliceType, geoid),
    sliceType,
    geoid,
    memberCount: null,
    siblingIndex: 1,
    photoUrl: null,
  }
}

function placeSlices(
  place: ResolvedPlace,
  own: Partial<Record<SliceType, SliceInfo>> = {},
): Partial<Record<SliceType, SliceInfo>> {
  /**
   * 🔴 A LEVEL THE VIEWER ALREADY HOLDS IS THEIR OWN ROW, NOT A SENTINEL.
   *
   * `own[sliceType]` is the member's slice at this level; if its geoid equals the
   * visited place's geoid at the same level, this is the same jurisdiction and
   * the member is a member of it. Handing back the sentinel there was the bug:
   * `whyNoWrite` found the sentinel absent from `ownedSliceIds` while
   * `placeKey(type, geoid)` WAS in `ownedPlaceKeys`, took branch 4 and answered
   * `sibling-shard` — about a place the viewer lives in.
   *
   * 🔴 It is NOT the self-visit edge case the deferred item described. The
   * overlap is per LEVEL, so it fires on the common path: a member in Asheville
   * looking at Buncombe County was told `sibling-shard` on the County tab AND on
   * the State tab, and the State tab overlaps on EVERY in-state visit. Refusing
   * to enter a place you fully hold — the other candidate fix — would not have
   * touched that, which is why this is the shape.
   *
   * Returning the real row fixes three things at once and adds no branch
   * anywhere else: `whyNoWrite` reaches branch 3 and answers null; the notice
   * stops rendering `Slice {viewingSliceIndex ?? '—'}` as "Slice —", because a
   * real row has a `siblingIndex`; and `memberCount` is the true count rather
   * than null, which is right — there IS a row to count.
   *
   * Everything that asks "what is MINE" still reads `slices`; this only changes
   * what the shell PRESENTS, which is the same one-substitution rule as before.
   */
  const entry = (sliceType: SliceType, geoid: string): SliceInfo => sliceEntry(own, sliceType, geoid)

  const out: Partial<Record<SliceType, SliceInfo>> = {}
  if (place.city) out['city'] = entry('city', place.city)
  if (place.county) out['county'] = entry('county', place.county)
  out['state'] = entry('state', place.state)
  // 🔴 Literals, never looked up: ev-accounts' SLICE_ASSIGNMENTS keys federal on
  // 'US' and assignUnifiedIfNotAssigned on 'UNIFIED' (research Q3.2).
  out['federal'] = entry('federal', place.nation)
  out['unified'] = entry('unified', place.unified)
  return out
}

/**
 * The national space, shaped the same way — two tabs and no place.
 *
 * 🔴 It is `placeSlices`' last two lines and nothing else, and that is the whole
 * point: the shell has ALWAYS been able to render these two tabs, because every
 * visited place carries a federal and a unified sentinel alongside its local
 * ones. What was missing was a way to reach them without naming a place first,
 * which is why a shared link to a national post dead-ended while the same post
 * was one tab away for anyone who had typed a city in.
 *
 * 🔴 It takes `own` for the same reason `placeSlices` does — a viewer who HOLDS
 * federal gets their real row, not a sentinel, so `whyNoWrite` reaches branch 3
 * instead of answering `sibling-shard` about the country they live in. In
 * practice a member holding federal never arrives here (`locatePost` answers
 * `own` for them first), but the parameter costs nothing and the asymmetry would
 * be a trap for whoever gives this a second caller.
 *
 * The same two geoid literals, for the same reason: ev-accounts' SLICE_ASSIGNMENTS
 * keys federal on 'US' and assignUnifiedIfNotAssigned on 'UNIFIED'.
 */
function nationalSlices(
  own: Partial<Record<SliceType, SliceInfo>> = {},
): Partial<Record<SliceType, SliceInfo>> {
  return {
    federal: sliceEntry(own, 'federal', 'US'),
    unified: sliceEntry(own, 'unified', 'UNIFIED'),
  }
}

/** Most local first — a place's own tab, before the ones it sits inside. */
const MOST_LOCAL_ORDER: GeoTabKey[] = ['city', 'county', 'state', 'federal', 'unified']

/**
 * The tab a newly named place should open on.
 *
 * 🔴 Somebody who types "Asheville" must arrive in Asheville. Without this they
 * land on whatever `cs_active_tab` last held — 'federal' by default — and the
 * answer to "show me Asheville" is a banner reading "United States of America".
 * A true page about the wrong thing is still the wrong answer.
 */
function mostLocalTab(slices: Partial<Record<SliceType, SliceInfo>>): GeoTabKey | null {
  for (const tab of MOST_LOCAL_ORDER) {
    if (slices[tab]) return tab
  }
  return null
}

type ActivePanel = 'friends' | 'directory' | null

const FEED_TABS = ['city', 'county', 'state', 'federal', 'unified'] as const

/**
 * The generic label for each geographic level. 🔴 A COMMUNITY HAS NO ENTRY HERE and
 * must never gain one: its label is `communities.name`, a row value, which is what
 * makes "EV Volunteer Team" a rename rather than six edits. `check:write-access` 92
 * fails on a community name written as a literal anywhere in `src/`.
 */
const TAB_LABELS: Record<GeoTabKey, string> = {
  city: 'City',
  county: 'County',
  state: 'State',
  federal: 'Federal',
  unified: 'Unified',
}

/** The generic level label for a slice. '' for a community, which is named, not levelled. */
function levelLabelFor(sliceType: SliceType): string {
  return TAB_LABELS[sliceType as GeoTabKey] ?? ''
}

const GEO_TAB_KEYS: GeoTabKey[] = ['city', 'county', 'state', 'federal', 'unified']

/**
 * EV Volunteers' slug — the one community with a bespoke surface (`VolunteerHub`'s
 * quick starts). 🔴 A SLUG, not a name: `communities.slug` is an identifier and
 * `communities.name` is a display string the team may change. Nothing else in the
 * shell knows one community from another, and nothing else should.
 */
const EV_VOLUNTEERS_SLUG = 'ev-volunteers'

/** Is this tab key one the member can actually open? */
function isKnownTabKey(key: string | null, communities: readonly CommunityInfo[]): key is TabKey {
  if (!key) return false
  const communityId = parseCommunityTab(key)
  if (communityId) return communities.some((c) => c.id === communityId)
  return (GEO_TAB_KEYS as string[]).includes(key)
}

/** A /post link followed while signed out, replayed once the session exists. */
const PENDING_POST_KEY = 'cs_pending_post'

/**
 * 🔴 PARTIAL, and empty, since Phase 20. These were exhaustive records over a closed
 * six-literal `TabKey`; a community key is an id, so no literal table can hold one.
 * An absent entry means the default — which is what every one of these held anyway:
 * no open thread, no sibling override, 'new', not scrolling to the latest. Read them
 * with the default spelled out (`?? null`, `?? 'new'`, `?? false`), never bare.
 */
const INITIAL_POST_IDS: Partial<Record<TabKey, string | null>> = {}

/** Which sibling each tab is currently showing; absent/null means the member's own. */
const INITIAL_VIEWING: Partial<Record<TabKey, SiblingSlice | null>> = {}

const INITIAL_FEED_MODES: Partial<Record<TabKey, SortMode>> = {}

const INITIAL_SCROLL_MAP: Partial<Record<TabKey, boolean>> = {}

export default function AppShell() {
  const { userId, isAuthenticated, isLoading: authLoading, loginUrl } = useAuth()
  const { slices, slicesById, hasJurisdiction, isLoading, isError: slicesError } = useAllSlices(userId)
  /**
   * 🔴 Hoisted here, like `useRepresentatives`, and NEVER called inside a feed panel:
   * every panel is mounted at once, so a hook in one runs once per tab.
   *
   * An ARRAY. Communities are not in the `slices` record — it is keyed by slice type,
   * so two of them would collapse into one slot and the second would vanish silently.
   */
  const { communities: ownCommunities, isLoading: communitiesLoading } = useCommunities(userId)

  // A signed-in member with no spaces is usually someone who set their address
  // after their session started, not someone without one. Ask the assigner again
  // before concluding they have no jurisdiction. See useEnsureSlices.
  const hasAnySlices = Object.keys(slices).length > 0

  /**
   * The place the viewer named, for this window only.
   *
   * 🔴 ITS OWN STATE, never `viewingSlices`. That one holds a `SiblingSlice` —
   * `{id, siblingIndex, memberCount}` — which is a SHARD INDEX within the
   * member's own geoid and structurally cannot represent another place
   * (research Q3.4 item 3). Widening it would make every existing reader of it
   * ambiguous. Two states, two meanings; 17-05's control is what keeps them from
   * being set at once.
   *
   * Hydrated from `sessionStorage` (geoids only — D-13), so the place survives a
   * reload and survives wouter dropping the query string on `/post/:postId`. A
   * new tab is a new visitor.
   */
  const [viewedPlace, setViewedPlace] = useState<ResolvedPlace | null>(() => readViewedPlace())
  /**
   * The NATIONAL SPACE: federal or unified, on screen with no place at all.
   *
   * 🔴 Its own state beside `viewedPlace`, not a widening of it. `ResolvedPlace`
   * has a non-nullable `state` on purpose — a placeless slice names no state and
   * inventing one seats a visitor somewhere at random — so the national space
   * cannot be expressed as a place without breaking the thing that keeps places
   * honest. Two states, two meanings, which is the same shape `viewedPlace`'s own
   * header argues for against `viewingSlices`.
   *
   * 🔴 MUTUALLY EXCLUSIVE with `viewedPlace`, enforced at every entry point
   * (`enterPlace`, `enterNationalSpace`, `leavePlace`). Both set at once would
   * make `onScreenSlices` answer from whichever branch is read first.
   *
   * Hydrated from `sessionStorage` for the reason the place is: wouter drops the
   * query string on `/post/:postId`, and a visitor who walks out of a national
   * thread to the National feed has nothing in the URL to rebuild from.
   */
  const [nationalSpace, setNationalSpace] = useState<PlacelessSliceType | null>(
    () => readViewedNationalSpace(),
  )
  // 🔴 useEnsureSlices is disabled without a userId — confirmed, not assumed: its
  // effect returns on `if (!userId …)` before anything else. A retry loop on the
  // welcome screen would be invisible and permanent.
  /**
   * 🔴 `hasAnySlices`, NOT `hasJurisdiction`, and the difference is measured rather
   * than theoretical: 1 of the 6 members in production holds a geographic slice and
   * no federal row (read 2026-12-27). Keyed on federal, that member would POST
   * /assign on every page load and meet "Setting up your civic spaces…" in place of
   * their feed each time, because `isAssigning` suppresses it.
   *
   * This expression is already exactly "has a GEOGRAPHIC slice" — `buildSliceRecord`
   * leaves communities out of the record — so it is both the smaller change and the
   * one that matches the name. C10 is fixed by that exclusion, not by narrowing this.
   */
  const assignmentStatus = useEnsureSlices({ userId, hasGeoSlices: hasAnySlices, isLoading })
  const isAssigning = assignmentStatus === 'assigning'

  /**
   * A signed-in viewer with a place on their account but no civic spaces — today, a basic
   * account that has added an address (ev-accounts CA_0368). They are shown their OWN place,
   * read-only, through the visiting path below, instead of an address prompt for an address
   * they already gave. See lib/ownPlace.ts.
   *
   * 🔴 Enabled only in exactly the state that used to render <LocationPrompt />, so the
   * lookup never runs for a member who holds spaces, and a viewer with no place on their
   * account still gets the prompt — which is right for them.
   */
  const wouldPromptForAddress =
    isAuthenticated && !!userId && !isLoading && !isAssigning && !hasJurisdiction && !slices['unified']
  const { place: ownPlace, isLoading: ownPlaceLoading } = useOwnPlace(userId, wouldPromptForAddress)
  const homePlace = wouldPromptForAddress ? ownPlace : null
  /**
   * What is on screen as a PLACE: the one the viewer named, else their own home place.
   * `viewedPlace` stays the viewer's choice alone — it is what `sessionStorage` holds and what
   * `leavePlace` clears — so leaving a named place lands back on the home place.
   */
  const shownPlace = viewedPlace ?? homePlace
  /**
   * 🔴 The shell is pointed at something that is NOT the viewer's own spaces.
   *
   * It was `isVisitingPlace` and it is no longer only about places: the national
   * space is a scope with no place in it at all (see `nationalSpace` below), and
   * a flag named for a place that is true when there is none is the kind of name
   * this file spends its comments preventing. Every reader of it wanted this
   * broader question — "hide the member's own affordances, do not write
   * `cs_active_tab`, show the shell to someone with no slices" — and not one
   * wanted "is `shownPlace` set"; the two readers that genuinely ask about a
   * place read `shownPlace` directly, as they always did.
   */
  const isVisiting = shownPlace !== null || nationalSpace !== null
  /** On their own home place rather than one they named: there is nowhere to "go back" to. */
  const isOnHomePlace = viewedPlace === null && homePlace !== null
  /**
   * 🔴 The one substitution. Everything that PRESENTS a place reads this;
   * everything that answers "what is MINE" keeps reading `slices`.
   */
  const onScreenSlices = useMemo(
    () =>
      shownPlace
        ? placeSlices(shownPlace, slices)
        : nationalSpace
          ? nationalSlices(slices)
          : slices,
    [shownPlace, nationalSpace, slices],
  )
  const { data: isModerator } = useIsModerator(userId)
  /**
   * 🔴 AUDIT — "on screen" is not "mine", and this is the pair that resolves it.
   *
   * Pitfall 9 proper. `useRepresentatives` calls `/representatives/me` with a
   * bearer token and CANNOT follow a place at all — there is no argument to
   * give it. The substitute is `usePlaceRepresentatives`, the anonymous
   * `POST /essentials/browse/by-area`, keyed on the visited place's most LOCAL
   * area. Same return type, so `Sidebar` and `SidebarMobile` are untouched.
   *
   * 🔴 BOTH are called unconditionally — rules of hooks — and only ONE fetches,
   * because the other's `enabled` is false. Hoisted here rather than called in
   * a panel: all five feed panels plus Volunteer mount at once, so a hook inside
   * one of them fires 6×. `check:explore-gate`'s `member-other-place` viewer
   * asserts exactly one by-area request per place change, which is the first
   * assertion anywhere that pins that rule.
   *
   * 🔴 `racesAreaFor(onScreenSlices)` — city else county else NULL. A place with
   * neither is federal or unified as the only level, which is not a place to ask
   * about; `racesAreaFor` answers null rather than falling back to the state
   * (its own doc says why at length), no request is made, and the sidebar shows
   * its existing no-representatives state, which is honest.
   *
   * For an observer with no place, `userId` is null AND `area` is null, so
   * neither query runs and the widget simply has no source.
   */
  const ownReps = useRepresentatives(userId)
  const placeReps = usePlaceRepresentatives(isVisiting ? racesAreaFor(onScreenSlices) : null)
  const repsData = isVisiting ? placeReps : ownReps
  /**
   * 🔴 AUDIT — STAYS THE MEMBER'S, PERMANENTLY. Ranking is about the READER,
   * not the place: it orders this member's Explore by this member's own
   * answers. Locked decision 7 — nothing aggregates, no endpoint serves a
   * slice-wide view of members' political answers, and none should be designed.
   * Pointing this at a place would be the first step towards asking for one.
   *
   * Hoisted for the same reason as repsData: all five feed panels plus
   * Volunteer mount at once, so a hook inside one of them fires 6×.
   *
   * 🔴 Explore is its FIRST consumer. The hook shipped complete and uncalled —
   * its own header already said where it belongs — so "Compass ranks topics"
   * had no running consumer at all until this call. It 401s for the dev id,
   * which is handled inside the hook: a synthetic id short-circuits to the
   * fixtures rather than making either request.
   */
  const compass = useCompassData(userId)
  /**
   * 🔴 Exclusion only, never selection. 45 of the 60 live Compass topics are
   * flagged for all three levels ("Ukraine Support" among them), so these flags
   * cannot pick out "what federal leaders attend to"; what they CAN do is keep
   * a local-only topic off Federal, which is the job levelFilterReason gives
   * them. A topic whose flags are absent is left in the map's hands as a miss,
   * and a miss passes the filter — refusing to show a topic because a side
   * lookup failed is worse than showing it.
   */
  const compassLevelFlags = useMemo(() => {
    const flags = new Map<string, CompassLevelFlags>()
    for (const topic of compass.topics) {
      if (
        typeof topic.applies_federal !== 'boolean' &&
        typeof topic.applies_state !== 'boolean' &&
        typeof topic.applies_local !== 'boolean'
      ) {
        continue
      }
      flags.set(topic.id, {
        federal: !!topic.applies_federal,
        state: !!topic.applies_state,
        local: !!topic.applies_local,
      })
    }
    return flags
  }, [compass.topics])
  const { theme, toggleTheme } = useTheme()

  // Both side panels collapse, each remembered per browser: the nav rail to icons
  // (lg up, where it is pinned), the right sidebar out of the grid (md up).
  const [navCollapsed, toggleNavCollapsed] = usePersistedCollapse('cs_nav_collapsed')
  const [sidebarCollapsed, toggleSidebarCollapsed] = usePersistedCollapse('cs_sidebar_collapsed')

  const [activePanel, setActivePanel] = useState<ActivePanel>(null)
  const [activeTab, setActiveTab] = useState<TabKey>(() => {
    const saved = localStorage.getItem('cs_active_tab')
    /**
     * 🔴 A COMMUNITY KEY IS ACCEPTED HERE WITHOUT CHECKING THE MEMBERSHIP, because
     * the communities have not loaded on the first render and rejecting one would
     * drop every member back to Federal on every reload. The effect below is what
     * drops a community the member no longer holds — including a `cs_active_tab` of
     * `'volunteer'` left by a session from before this phase, which parses as neither
     * a geographic key nor a community and falls through to 'federal' right here.
     */
    const remembered = (
      saved && (isCommunityTab(saved) || (GEO_TAB_KEYS as string[]).includes(saved)) ? saved : 'federal'
    ) as TabKey
    // 🔴 A window rehydrating a visited place opens IN that place, not in the
    // tab a previous session left behind. `cs_active_tab` is the member's choice
    // for their OWN spaces and is never written while visiting, so without this
    // every reload of a visited place would land on 'federal'.
    return viewedPlace ? (mostLocalTab(placeSlices(viewedPlace)) ?? remembered) : remembered
  })
  const [activePostIds, setActivePostIds] = useState<Partial<Record<TabKey, string | null>>>(INITIAL_POST_IDS)
  const [scrollToLatestMap, setScrollToLatestMap] = useState<Partial<Record<TabKey, boolean>>>(INITIAL_SCROLL_MAP)
  const [viewingSlices, setViewingSlices] = useState<Partial<Record<TabKey, SiblingSlice | null>>>(INITIAL_VIEWING)
  // The tab bar (New/Top) and search live above the panels now, so their state does
  // too: one sort per tab, one search box for whichever tab is showing.
  const [feedModes, setFeedModes] = useState<Partial<Record<TabKey, SortMode>>>(INITIAL_FEED_MODES)
  const [searchQuery, setSearchQuery] = useState('')
  // Explore is the default for a plain visit — deliberately not persisted. A /post link,
  // a notification, or a draft being posted switches to Conversations.
  const [forumView, setForumView] = useState<ForumView>('explore')
  // Hoisted like repsData, and for the active tab only: the banner is the one consumer.
  /**
   * 🔴 AUDIT — FOLLOWS `onScreenSlices`. "When does this place vote next" is a
   * fact ABOUT THE PLACE, and the banner that renders it is the visited place's
   * banner. The endpoint is anonymous and keyed on the area, so it needs nothing
   * new; left on `slices` it would caption another city's banner with the
   * member's own election.
   */
  const nextElection = useNextElection(electionAreaFor(onScreenSlices[activeTab as GeoTabKey], onScreenSlices['state']), userId)
  const [modQueueOpen, setModQueueOpen] = useState(false)
  // The nav rail is pinned from lg up; below that it lives in this drawer.
  const [navDrawerOpen, setNavDrawerOpen] = useState(false)

  const [, navigate] = useLocation()
  // The post id the route effect has already acted on, so a URL this component
  // pushed itself does not bounce back through openPost.
  const handledRoutePostRef = useRef<string | null>(null)
  const [, postRouteParams] = useRoute('/post/:postId')
  const routePostId = postRouteParams?.postId ?? null

  // Per-tab scroll position preservation (HUB-08).
  //
  // 🔴 THE PAGE SCROLLS, NOT THE PANELS. Each panel used to own an overflow-y-auto box
  // whose scrollTop survived being CSS-hidden. With whole-page scrolling there is one
  // window.scrollY shared by every tab, so it is saved per tab on the way out and put
  // back on the way in — and separately around opening a thread, since the feed it
  // came from is hidden (not unmounted) while the thread shows.
  const scrollPositions = useRef<Record<string, number>>({})
  const feedScrollBeforeThread = useRef<Record<string, number>>({})
  // Zero-height marker just above the sticky tab bar: where "the top of the content" is.
  // The bar itself cannot be measured for this — once stuck, it reports the header's edge.
  const contentTopRef = useRef<HTMLDivElement>(null)
  /**
   * One handle per tab, created on first use. It used to be built eagerly from a
   * fixed list of six; a community's key is an id, so the set is not known until the
   * communities load. A ref map is a cache, not render output — making one on demand
   * is the same work, done later.
   */
  const panelRefs = useRef<Record<string, React.RefObject<FeedPanelHandle | null>>>({})
  const panelRefFor = useCallback((tab: TabKey) => {
    panelRefs.current[tab] ??= createRef<FeedPanelHandle>()
    return panelRefs.current[tab]
  }, [])

  // Header + stuck tab bar, as --cs-sticky-offset: where content that sticks inside the
  // feed column (ThreadView's topic header) has to stop. The tab bar wraps to two rows
  // below md, so this is measured rather than hardcoded. A callback ref, because the bar
  // only mounts once the feed does.
  const tabBarRef = useCallback((bar: HTMLDivElement | null) => {
    const header = document.querySelector('header')
    if (!bar || !header) return
    const root = document.documentElement
    const update = () => {
      root.style.setProperty('--cs-sticky-offset', `${header.offsetHeight + bar.offsetHeight}px`)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(bar)
    observer.observe(header)
    return () => {
      observer.disconnect()
      root.style.removeProperty('--cs-sticky-offset')
    }
  }, [])

  /** Brings the tab bar up under the header if the page is scrolled past it; never scrolls down. */
  const scrollToContentTop = useCallback(() => {
    requestAnimationFrame(() => {
      const marker = contentTopRef.current
      if (!marker) return
      const headerHeight = document.querySelector('header')?.getBoundingClientRect().height ?? 0
      const top = marker.getBoundingClientRect().top + window.scrollY - headerHeight
      if (window.scrollY > top) window.scrollTo({ top: Math.max(0, top) })
    })
  }, [])

  /**
   * 🔴 THE COMMUNITY TABS DISAPPEAR WHILE VISITING A PLACE, and return on leaving.
   *
   * That used to fall out of `onScreenSlices` — `placeSlices` never carries a
   * volunteer entry — and with communities in their own array it has to be said.
   * The rule is the same one and for the same reason: a community is not a place,
   * so it is not part of the place someone is looking at. `check:place-entry` 8
   * reads exactly this pair.
   */
  const communities: CommunityInfo[] = isVisiting ? [] : ownCommunities

  /** The community whose tab is open, or null on a geographic tab. */
  const activeCommunity = useMemo(() => {
    const id = parseCommunityTab(activeTab)
    return id ? (communities.find((c) => c.id === id) ?? null) : null
  }, [activeTab, communities])

  /** A community tab's label is its name; a geographic tab's is its level. */
  const activeTabLabel = activeCommunity?.name ?? TAB_LABELS[activeTab as GeoTabKey] ?? ''

  /**
   * The slices row behind the open community. Communities point at a slice by id, and
   * `slices` is keyed by type — so this is the by-id map's reason for existing. Null
   * while the membership query is still in flight, which renders nothing rather than
   * an empty feed attributed to the community.
   */
  const activeCommunitySlice = activeCommunity ? (slicesById[activeCommunity.sliceId] ?? null) : null

  // The right sidebar is hidden entirely on Volunteer, and when the member collapses
  // it, so the content grid drops to a single column then — otherwise its track
  // survives as dead space to the right of the feed.
  //
  // Otherwise its width follows the space there is rather than the breakpoint: 26% of
  // the content grid, held between 17rem (the narrowest the widgets read well at — the
  // location line still fits on one row) and 20rem. That is the floor on tablets and
  // small laptops and reaches the cap only around 1440px, so the feed gets the rest —
  // and collapsing the nav rail widens both together. The percentage resolves against
  // the grid container, not the viewport.
  const showSidebar = !isCommunityTab(activeTab) && !sidebarCollapsed
  const contentGridCols = showSidebar
    ? 'grid-cols-1 md:grid-cols-[minmax(0,1fr)_clamp(17rem,26%,20rem)]'
    : 'grid-cols-1'
  // The place picker under the banner. Lifted here because its Change lives in two
  // places: PlaceStrip below md, and the tab bar beside the sidebar toggle from md.
  const [placePickerOpen, setPlacePickerOpen] = useState(false)

  // Keep the active tab on a slice the member actually has.
  //
  // activeTab is restored from localStorage and otherwise defaults to 'federal',
  // neither of which knows which slices exist. When it names one they do not have,
  // the feed column renders nothing at all: that tab's panel returns null for a
  // missing slice, and every other panel is CSS-hidden because it is not active.
  // The result is a tab bar above an empty page, with nothing to say why.
  //
  // 🔴 `onScreenSlices`, so a visited place with no incorporated city moves off
  // the City tab the same way an unincorporated member does. The REMEMBERED tab
  // is only rewritten when the viewer is on their own spaces: another city's
  // answer must not clobber what a member chose for theirs.
  const hasAnyOnScreenSlices = Object.keys(onScreenSlices).length > 0

  // Open the home place on its most LOCAL tab, the way `enterPlace` opens a named one. The
  // effect below only moves off a tab the place lacks, and every place has Federal, so a
  // basic account's home place used to open on Federal rather than on its own city. Once per
  // home place, so the viewer's own tab choices afterwards stand.
  const landedHomePlaceKey = useRef<string | null>(null)
  useEffect(() => {
    if (!isOnHomePlace || !homePlace) return
    const key = `${homePlace.state}/${homePlace.county ?? ''}/${homePlace.city ?? ''}`
    if (landedHomePlaceKey.current === key) return
    landedHomePlaceKey.current = key
    const landing = mostLocalTab(placeSlices(homePlace))
    if (landing) setActiveTab(landing)
  }, [isOnHomePlace, homePlace])
  useEffect(() => {
    /**
     * 🔴 A community tab is VALID even though `onScreenSlices` has no entry for it —
     * communities are not in that record, by design. It is valid while the
     * communities are still loading too, or this effect would bounce a member off
     * their own community on every load, before the list arrives.
     *
     * When they have loaded and the key names a community the member does not hold —
     * removed since, or a key from another account in the same browser — it falls
     * through here and lands on a real tab. That is the stale-key case, and it is why
     * the fallback must stay a GEOGRAPHIC tab: a community is never a safe default.
     */
    if (communitiesLoading || activeCommunity) return
    /**
     * 🔴 A key that is NEITHER a geographic tab NOR a community the member holds is
     * moved off even though `onScreenSlices` may answer for it. `'volunteer'` is
     * exactly that key: it still indexes the slices record (EV Volunteers keeps that
     * type until A1), so the test below would conclude the tab is fine — while no
     * panel renders for it and no community claims it, leaving a banner over an
     * empty column with nothing to correct it.
     */
    const isGeoTab = (GEO_TAB_KEYS as string[]).includes(activeTab)
    if (!isGeoTab) {
      if (isLoading || !hasAnyOnScreenSlices) return
      const landing = GEO_TAB_KEYS.find((tab) => onScreenSlices[tab])
      if (landing) {
        setActiveTab(landing)
        if (!isVisiting) localStorage.setItem('cs_active_tab', landing)
      }
      return
    }
    if (isLoading || !hasAnyOnScreenSlices || onScreenSlices[activeTab as GeoTabKey]) return
    const firstAvailable = GEO_TAB_KEYS.find((tab) => onScreenSlices[tab])
    if (firstAvailable) {
      setActiveTab(firstAvailable)
      if (!isVisiting) localStorage.setItem('cs_active_tab', firstAvailable)
    }
  }, [isLoading, hasAnyOnScreenSlices, onScreenSlices, activeTab, isVisiting, communitiesLoading, activeCommunity])

  const handleViewSlice = useCallback((tab: TabKey, sibling: SiblingSlice, ownSliceId: string) => {
    setViewingSlices((prev) => ({ ...prev, [tab]: sibling.id === ownSliceId ? null : sibling }))
    // The open thread and the saved scroll offset both belong to the slice being
    // left, so neither means anything in the one being opened.
    setActivePostIds((prev) => ({ ...prev, [tab]: null }))
    scrollPositions.current[tab] = 0
    scrollToContentTop()
  }, [scrollToContentTop])

  /**
   * Everything that belonged to the place being left, in one place.
   *
   * 🔴 The two clears are the ones that get forgotten, and both produce the same
   * bug from opposite directions: state computed for one place, read inside a
   * shell pointed at another.
   *
   *   - `viewingSlices` is a SHARD INDEX within the MEMBER'S OWN geoid. While
   *     another place is on screen it means nothing, and leaving it set means
   *     leaving the place re-lands the member on a sibling shard they never
   *     chose.
   *   - `activePostIds` is an OPEN THREAD, and it belongs to the place being
   *     left. `handleStartConversation` already does exactly this when it
   *     re-targets a draft, and says why: *"Leaving it open would render a
   *     sibling's post with isViewOnly cleared."* Same reasoning, wider case.
   *
   * The URL closes with the thread, so a reload does not reopen it either —
   * again the same thing `handleStartConversation` does.
   */
  const clearPlaceScopedState = useCallback(() => {
    setViewingSlices(INITIAL_VIEWING)
    setActivePostIds(INITIAL_POST_IDS)
    if (Object.values(activePostIds).some(Boolean)) navigate('/')
    scrollPositions.current = {}
    scrollToContentTop()
  }, [activePostIds, navigate, scrollToContentTop])

  /**
   * A place was named — by the welcome screen's picker, and by the shell's copy
   * of the same picker in `PlaceStrip`. ONE handler behind both entry points
   * (D-19), the same way one `PlacePicker` is behind both controls.
   *
   * 🔴 `cs_active_tab` is deliberately NOT written. It is the member's choice
   * for their own spaces, and another city's answer must not clobber it.
   */
  const enterPlace = useCallback((place: ResolvedPlace) => {
    setViewedPlace(place)
    writeViewedPlace(place)
    // 🔴 The national space stands down. Naming a place is how a visitor who
    // arrived on a national thread moves on, and two scopes set at once would
    // leave `onScreenSlices` answering from whichever branch is read first.
    setNationalSpace(null)
    writeViewedNationalSpace(null)
    const landing = mostLocalTab(placeSlices(place))
    if (landing) setActiveTab(landing)
    setForumView('explore')
    clearPlaceScopedState()
  }, [clearPlaceScopedState])


  /**
   * Back out of a visited place.
   *
   * For a signed-out visitor this lands on the welcome screen with no extra
   * branch: `showShell` is `showFeedForMember || isVisiting`, and clearing
   * the place makes both false.
   *
   * 🔴 The member's own remembered tab comes back with them. `cs_active_tab` is
   * never written while visiting (see `handleTabChange`), so it still holds the
   * tab they were on before the trip — restoring it is what makes "Back to my
   * spaces" land where they left rather than on whichever tab the other city
   * happened to open. A remembered tab they hold no slice for is handled by the
   * "keep the active tab on a slice the member actually has" effect above.
   */
  const leavePlace = useCallback(() => {
    setViewedPlace(null)
    writeViewedPlace(null)
    // Both scopes, so "Back to the welcome screen" means it from the national
    // space too — `showShell` reads `isVisiting`, which is false only when
    // neither is set.
    setNationalSpace(null)
    writeViewedNationalSpace(null)
    clearPlaceScopedState()
    let remembered: string | null = null
    try {
      remembered = localStorage.getItem('cs_active_tab')
    } catch {
      /* blocked — the tab they were on simply is not remembered */
    }
    if (isKnownTabKey(remembered, ownCommunities)) setActiveTab(remembered)
    /**
     * 🔴 `ownCommunities` IS A DEPENDENCY. Without it this callback keeps its
     * mount-time closure — `clearPlaceScopedState` only changes when `activePostIds`
     * does, and that stays the same empty object until a thread is opened — so
     * `ownCommunities` would still be `[]` from before the query resolved, and a
     * remembered COMMUNITY tab would never be recognised. The member would come back
     * from a visit onto whichever geographic tab the trip left them on, which is the
     * half of "Back to my spaces" this comment promises.
     */
  }, [clearPlaceScopedState, ownCommunities])

  const handleTogglePanel = useCallback((panel: 'friends' | 'directory') => {
    setActivePanel((prev) => (prev === panel ? null : panel))
    setNavDrawerOpen(false)
  }, [])

  const handleTabChange = useCallback((newTab: TabKey) => {
    // Save current tab's scroll position before switching
    scrollPositions.current[activeTab] = window.scrollY
    setSearchQuery('')
    /**
     * 🔴 Only for the member's OWN spaces. `cs_active_tab` is their choice for
     * their own shell, and another city's answer must not clobber it — the rule
     * `enterPlace` states, the "keep the active tab on a slice the member
     * actually has" effect already honours, and `check-explore-gate.mjs` tells
     * its reader about ("AppShell deliberately never WRITES this key while
     * visiting"). This line was the one place that did write it: a member who
     * visited Portland and pressed State came back to their own State tab
     * afterwards, and `leavePlace` had nothing true left to restore.
     */
    if (!isVisiting) localStorage.setItem('cs_active_tab', newTab)
    setActiveTab(newTab)
    setNavDrawerOpen(false)
  }, [activeTab, isVisiting])

  // One resolver behind both notification clicks and /post/:postId links, so a
  // shared link and a notification land in the same place by the same route.
  const { locatePost } = useNotificationRouting(slices, ownCommunities)

  const openPost = useCallback(async (postId: string, scrollToLatest: boolean) => {
    const found = await locatePost(postId)

    if (found.kind === 'unavailable') {
      /**
       * One message for not-found, deleted and not-yours alike: saying which it was
       * would tell someone whether a post they cannot read exists. 🔴 The conflation
       * stays; the WORDING had to split. Since Phase 18 this line is also what a
       * signed-out reader gets, and "isn't in one of your civic spaces" describes a
       * membership relation they do not have — it is the most-seen failure string on
       * the new public path and it was addressed to the wrong half of its audience.
       * Both branches say exactly as little as the other.
       */
      toast.error(
        isAuthenticated
          ? "That conversation isn't in one of your civic spaces"
          : "That conversation isn't available to read",
      )
      navigate('/', { replace: true })
      return
    }

    /**
     * 🔴 THE PLACE GOES, and it has to go here rather than anywhere downstream.
     *
     * This is behind a notification click and behind every `/post/:postId`
     * link. `locatePost` resolves against the member's OWN slices — note
     * `useNotificationRouting(slices)`, which takes `slices` and must KEEP
     * taking `slices`: a post is located by where it is, not by where the shell
     * happens to be pointed. So without this a notification click renders the
     * member's own thread inside a shell pointed at another city, with the gate
     * computed against a slice that is not on screen.
     *
     * 🔴 AFTER the `unavailable` return, not before it. A link that resolves to
     * nothing opens nothing, so there is no wrong shell to rescue anybody from —
     * and clearing the place there would yank a visitor out of the city they
     * were reading because somebody sent them a dead link.
     */
    /**
     * 🔴 Phase 18: a public post the viewer holds nothing in.
     *
     * This branch runs BEFORE the place is cleared below, because unlike every
     * other outcome it is the one case where a place has to be SET. A signed-out
     * visitor following a shared link has no slices to resolve against and no
     * place in session, so the post's own slice is the only thing that can say
     * where to go — which is exactly what `get_public_post` returns.
     *
     * 🔴 It must NOT stash to `cs_pending_post` and bounce through login. That
     * stash exists because the accounts hub is sent a fixed redirect with no
     * path, and it was the right answer while conversations were members-only.
     * Sending someone to sign in to read something they may already read is now
     * just a door in front of an open room.
     */
    if (found.kind === 'public') {
      /**
       * 🔴 THREE outcomes, and the placeless one used to be a dead end.
       *
       * A `federal` or `unified` post names no state, so `placeForPublicPost`
       * refuses to derive a place for it — correctly; inventing one seats a
       * visitor somewhere at random. The shell then read that refusal as "you
       * cannot read this" and said so: *"in the national space — sign in to read
       * it"*, about a post `get_public_post` had ALREADY handed them, on the one
       * tab every member has. That is the door-in-front-of-an-open-room the
       * `cs_pending_post` comment below rejects, built the other way round.
       *
       * It is now the national space — two tabs, no place — and nothing else on
       * this path changes: the same tab switch, the same single-thread reset.
       * `destinationForPublicPost` owns the decision so it can be checked
       * without a browser.
       */
      const destination = destinationForPublicPost(found.sliceType, found.geoid)
      if (destination.kind === 'unavailable') {
        /**
         * 🔴 Unreachable today and deliberately kept: `locatePost` answers
         * `public` only where `get_public_post` returned a row, and that RPC
         * serves the five public slice types alone. If a sixth ever arrives —
         * or a members-only one slips through — it lands HERE, worded exactly
         * like the `unavailable` outcome above, rather than falling into the
         * national space by being "not a place". Fail closed, and say as little
         * as the branch that already says as little as possible.
         */
        toast.error(
          isAuthenticated
            ? "That conversation isn't in one of your civic spaces"
            : "That conversation isn't available to read",
        )
        navigate('/', { replace: true })
        return
      }
      // The link worked without a session, so there is nothing to replay after
      // one. Leaving the stash would re-open this post the next time they sign
      // in, long after they have moved on.
      try {
        localStorage.removeItem(PENDING_POST_KEY)
      } catch {
        /* blocked — nothing was ever stashed */
      }
      /**
       * 🔴 Both scopes written on both branches, so one cannot survive the other.
       * A visitor who read a city thread and then followed a national link would
       * otherwise keep the city as `viewedPlace`, and `onScreenSlices` reads the
       * place branch first — they would land on a National tab under Asheville's
       * banner, holding Asheville's sentinels.
       */
      if (destination.kind === 'place') {
        setViewedPlace(destination.place)
        writeViewedPlace(destination.place)
        setNationalSpace(null)
        writeViewedNationalSpace(null)
      } else {
        setNationalSpace(destination.sliceType)
        writeViewedNationalSpace(destination.sliceType)
        setViewedPlace(null)
        writeViewedPlace(null)
      }
      const tab = found.sliceType as TabKey
      /**
       * 🔴 NOT `handleTabChange`. It writes `cs_active_tab` whenever
       * `!isVisiting`, and `isVisiting` is `viewedPlace !== null`
       * read from THIS render — `setViewedPlace` above has not flushed, and
       * the callback closes over the previous value, so the guard is still
       * `false` and the write happens. A member whose remembered tab is City,
       * opening a shared link to a State post in another state, came back to
       * State afterwards and `leavePlace` had nothing true left to restore.
       * `enterPlace` avoids this the same way and says so.
       */
      scrollPositions.current[activeTab] = window.scrollY
      setSearchQuery('')
      setNavDrawerOpen(false)
      setActiveTab(tab)
      setForumView('conversations')
      /**
       * Every tab, not just the target. `clearPlaceScopedState()` is the usual
       * reset but it also `navigate('/')`s, which would kill the deep link we
       * are in the middle of opening. Without this, a thread left open on
       * another tab survives into the visited place: that tab is now a `place:`
       * sentinel, so it would re-render a post from the member's OWN slice as a
       * public one, under the visited place's banner and with the narrow
       * projection.
       */
      setViewingSlices(INITIAL_VIEWING)
      setActivePostIds({ ...INITIAL_POST_IDS, [tab]: postId })
      setScrollToLatestMap((prev) => ({ ...prev, [tab]: scrollToLatest }))
      return
    }

    setViewedPlace(null)
    writeViewedPlace(null)

    handleTabChange(found.tab)
    setForumView('conversations')
    // A sibling shard is readable but not writable, so open the tab pointed at
    // that shard — the feed and thread both go view-only off this.
    setViewingSlices((prev) => ({
      ...prev,
      [found.tab]: found.kind === 'sibling' ? found.sibling : null,
    }))
    setActivePostIds((prev) => ({ ...prev, [found.tab]: postId }))
    setScrollToLatestMap((prev) => ({ ...prev, [found.tab]: scrollToLatest }))
    // isAuthenticated is read by both toast branches above: the same outcome has to
    // be worded for a member and for a visitor, who are told exactly as little.
  }, [locatePost, handleTabChange, navigate, isAuthenticated])

  const handleNotificationNavigate = useCallback(
    (postId: string) => openPost(postId, true),
    [openPost],
  )

  /**
   * Opening or closing a thread moves the URL with it, so a thread can be
   * shared, bookmarked, and closed with the browser's back button.
   */
  const handleNavigateToThread = useCallback((tab: TabKey, postId: string | null) => {
    setScrollToLatestMap((prev) => ({ ...prev, [tab]: false }))
    if (postId) {
      // Opening: remember where the feed was, then show the thread from its top.
      feedScrollBeforeThread.current[tab] = window.scrollY
      scrollToContentTop()
    } else {
      // Closing: the feed comes back exactly where it was left.
      const saved = feedScrollBeforeThread.current[tab] ?? 0
      requestAnimationFrame(() => window.scrollTo({ top: saved }))
    }
    setActivePostIds((prev) => ({ ...prev, [tab]: postId }))
    // Record it as already handled: the route effect below would otherwise see
    // the URL we just pushed and re-resolve a thread that is already open.
    handledRoutePostRef.current = postId
    navigate(postId ? `/post/${postId}` : '/')
  }, [navigate, scrollToContentTop])

  /**
   * A /post/:postId link. Held until the member's slices have loaded, because
   * resolving a post means matching its slice against theirs.
   */
  useEffect(() => {
    if (!routePostId) {
      handledRoutePostRef.current = null
      return
    }
    if (handledRoutePostRef.current === routePostId) return
    /**
     * 🔴 Phase 18 OPENED THIS GATE, and it was `!isAuthenticated || isLoading ||
     * !hasAnySlices` — three conditions a signed-out visitor fails on all of.
     * That was right while every post was members-only: resolving one meant
     * matching its slice against the viewer's, and someone with no slices could
     * match nothing, so the only thing left to do was stash the link and send
     * them to sign in.
     *
     * `locatePost` can now answer for a reader with no slices at all: it runs the
     * member lookup first and falls through to `get_public_post`. So the wait is
     * only for the member half — do not resolve while a member's slices are still
     * arriving, or a post in their OWN slice resolves as a public one and they
     * get the narrow projection of their own neighbours.
     *
     * 🔴 `authLoading` is in here and `isAuthenticated` is not. Whether they have
     * a session decides WHICH path answers; whether we have finished finding out
     * decides whether to ask at all. Dropping authLoading would resolve every
     * deep link as public during the first render after a reload.
     */
    if (authLoading) return
    /**
     * 🔴 `slicesError` is in here, and leaving it out was a live defect.
     * `useAllSlices` returns `{}` both when a member holds nothing AND when its
     * query failed — `retry: 1` gives up and `isLoading` goes false either way. A
     * member whose slices failed to load would then resolve their OWN city's post
     * through the public fallback: `placeForPublicPost` would seat them in their own
     * city as a visitor, every tab a sentinel, reading their own neighbours through
     * the narrow projection with no composer anywhere — and `handledRoutePostRef`
     * would stop it re-resolving. Waiting is the right answer to a failed query; an
     * Inform account, which genuinely holds nothing, is unaffected because its query
     * SUCCEEDS with an empty result.
     */
    if (isAuthenticated && (isLoading || slicesError)) return
    handledRoutePostRef.current = routePostId
    void openPost(routePostId, false)
  }, [routePostId, isAuthenticated, authLoading, isLoading, slicesError, openPost])

  /**
   * A signed-out visitor following a link: remember the post across login.
   *
   * The accounts hub is sent a fixed `redirect` back to this app's origin, so
   * the path does not survive the round trip. Stashing it here keeps the link
   * working without changing LOGIN_URL — whether that hub accepts an arbitrary
   * path is its policy, and a rejected redirect would break login itself.
   */
  useEffect(() => {
    if (authLoading || isAuthenticated || !routePostId) return
    try {
      localStorage.setItem(PENDING_POST_KEY, routePostId)
    } catch {
      // Storage blocked — the link simply will not survive login.
    }
  }, [authLoading, isAuthenticated, routePostId])

  useEffect(() => {
    if (!isAuthenticated || isLoading || !hasAnySlices || routePostId) return
    let pending: string | null = null
    try {
      pending = localStorage.getItem(PENDING_POST_KEY)
      if (pending) localStorage.removeItem(PENDING_POST_KEY)
    } catch {
      return
    }
    if (pending) {
      handledRoutePostRef.current = pending
      void openPost(pending, false)
      navigate(`/post/${pending}`, { replace: true })
    }
  }, [isAuthenticated, isLoading, hasAnySlices, routePostId, openPost, navigate])

  const handleForumViewChange = useCallback((view: ForumView) => {
    setForumView(view)
    scrollToContentTop()
  }, [scrollToContentTop])

  /**
   * The viewer's OWN memberships, in the two shapes whyNoWrite() asks about.
   *
   * 🔴 Built from `slices` — what the MEMBER HOLDS — and never from anything on
   * screen. Research Q3.4 lists four places this shell already conflates "on
   * screen" with "mine"; this is the one that decides whether a write is
   * offered, so it is the one where that conflation would be worst. A later
   * phase adds state for the things that SHOULD follow a visited place; these
   * two are not among them and must not be rebuilt from it.
   *
   * Both are empty for a guest AND for an Inform account, which holds no
   * slice_members rows — which is how D-04 ("treat Inform as a guest") is
   * satisfied by the data rather than by a tier check someone has to remember.
   *
   * 🔴 AUDIT, re-read now that the thing it warns against EXISTS. 17-02 wrote
   * "a later phase adds state for the things that SHOULD follow a visited
   * place"; that state is `viewedPlace`/`onScreenSlices` above, and these two
   * are not among them. Build either from `onScreenSlices` and whyNoWrite
   * answers null for every place anybody looks at — the fail-open this module
   * was extracted to close, re-entering through the back door.
   */
  const ownedSliceIds = useMemo(
    () => new Set(Object.values(slices).map((s) => s.id)),
    [slices],
  )
  const ownedPlaceKeys = useMemo(
    () => new Set(Object.values(slices).map((s) => placeKey(s.sliceType, s.geoid))),
    [slices],
  )
  /**
   * 🔴 Whether "Back to my spaces" has anywhere to go. D-04 says an Inform
   * account receives exactly what an anonymous visitor receives — and an Inform
   * account holds no slice_members rows, so `whyNoWrite` lands it in
   * `'other-place'` BY CONSTRUCTION, the same branch a member visiting another
   * city lands in. `ReplyClosedNotice` gates the control on that reason, which
   * correctly excludes the signed-out visitor and does NOT exclude Inform: the
   * one account D-04 says must be treated as a visitor was being offered a
   * control named after spaces it has not got, and pressing it ran `leavePlace`
   * and dropped it on the welcome screen.
   *
   * Reason cannot tell those two apart — membership can, and it is data rather
   * than a tier term, which is the distinction `whyNoWrite`'s header insists on.
   */
  const hasOwnSpaces = ownedSliceIds.size > 0

  /**
   * The shard on screen for the active tab, and WHY the viewer may not write in
   * it — one of 'signed-out' | 'no-slice' | 'other-place' | 'sibling-shard', or
   * null meaning they may.
   *
   * 🔴 This replaced `!!activeSlice && !!activeViewing && activeViewing.id !==
   * activeSlice.id`, which FAILED OPEN: with no slice at all the expression is
   * false — "not gated" — so a signed-out visitor and a member on a tab they
   * hold no slice for were both offered a composer RLS can only refuse. The
   * answer now comes from one pure function (src/lib/writeAccess.ts), asked
   * once here and once per feed panel, so the two cannot drift apart.
   *
   * 🔴 Declared here, above handleStartConversation, rather than beside the other
   * derived render values below: that callback needs it in its dependency array,
   * and a block-scoped const cannot be named before it is declared. The feed reads
   * this same value (see the FEED_TABS map), so the two cannot disagree.
   */
  const activeSlice = activeCommunitySlice ?? onScreenSlices[activeTab as GeoTabKey]
  /**
   * 🔴 Ignored while visiting a place. `viewingSlices` is a shard index within
   * the MEMBER's own jurisdiction; combining it with another place's slice would
   * produce a viewed id from one place and a geoid from another — the shape
   * whyNoWrite cannot answer honestly about.
   */
  const activeViewing = isVisiting ? null : viewingSlices[activeTab]
  /**
   * 🔴 `activeViewing` is a SiblingSlice — { id, siblingIndex, memberCount } — and
   * carries no sliceType and no geoid. They come from `activeSlice`, which is the
   * same jurisdiction by construction: a sibling shares (slice_type, geoid), which
   * is exactly what posts_select_sibling_slice joins on. SiblingSlice is NOT
   * widened to carry a place; it is a shard index, and a visited place gets its
   * own state rather than an overloaded one (research Q3.4 item 3).
   *
   * With no slice for this tab the viewed slice has a null id — honest, and the
   * common case for a place nobody is a member of. `whyNoWrite` reaches a reason
   * on a null id BEFORE any membership test, which is how it fails closed.
   */
  const activeViewedSlice: ViewedSlice = activeSlice
    ? { id: activeViewing?.id ?? activeSlice.id, sliceType: activeSlice.sliceType, geoid: activeSlice.geoid }
    : { id: null, sliceType: activeTab, geoid: null }
  /**
   * The two things `whyNoWrite` cannot know, both folded in by `writeGate`.
   *
   * 🔴 `writeRefused` — the database has already refused a write on this page.
   * One latch for the whole shell, cleared by nothing but a reload; see
   * src/lib/writeRefusal.ts for why.
   *
   * 🔴 `isSuspended` — our `connected_profiles` mirror says this member is
   * suspended. It is HOISTED HERE on purpose, and not only because of the
   * all-six-panels-mount-at-once rule: it used to be read separately in
   * SliceFeedPanel and ThreadView, which did three different things with it and
   * none of them the generic notice. One read, one gate, one door. `useProfile`
   * is keyed on the viewer's id and is already in the React Query cache from
   * those panels, so this is a cache hit rather than a seventh request.
   *
   * 🔴 The mirror is sound in THIS direction and unreliable in the other:
   * `connect` is written first and our copy after (ev-accounts reply 12 §1,
   * measured), so true means truly suspended, while false may simply mean the
   * mirror never landed — which is the case `writeRefused` catches. Neither
   * input replaces the other. See writeGate.
   */
  const writeRefused = useWriteRefused()
  const { profile: viewerProfile } = useProfile(userId)
  const isSuspended = viewerProfile?.is_suspended === true
  const { isViewOnly: activeIsViewOnly, reason: activeNoWriteReason } = writeGate(
    whyNoWrite({
      viewed: activeViewedSlice,
      ownedSliceIds,
      ownedPlaceKeys,
      isAuthenticated,
    }),
    writeRefused,
    isSuspended,
  )

  /**
   * Explore → Conversations with a topic's draft in the composer.
   *
   * 🔴 The draft KEY names the jurisdiction, and that — not the tab on screen — decides
   * where it posts: a draft started for Bloomington must not land in whichever community
   * happens to be showing, or in a new one after the member moves. The check is
   * `canPostDraft`, the pure guard, and not a comparison written out again here: a copy
   * inside this callback could not be reached by scripts/check-composition.mjs, and
   * "a post must not land in the wrong jurisdiction" is the phase's loudest anti-goal.
   *
   * A signed-out visitor is sent through the real sign-in; ExploreView replays this
   * after they return, from a resume marker carrying the whole key.
   */
  const handleStartConversation = useCallback((key: string, draft: ExploreDraft, _destinationName: string | null, topic?: ExploreTopic) => {
    /**
     * 🔴 Defence in depth, at the far end of all three composer paths. Explore must
     * not OFFER this while view-only (16-CONTEXT locked decision 4) and RLS would
     * reject the insert anyway; a stale closure, or a future reordering of the route
     * and resume effects, must not be the one path that gets through.
     *
     * The reset below (setViewingSlices → null) stays as the backstop behind this,
     * and it is what makes the deep-link race harmless today: even if a resume fired
     * while view-only, the composer would open on the member's OWN shard. This
     * refusal is what stops it being asked to in the first place. Never delete one
     * and keep the other — assertion 10 of check:explore-gate watches the pair.
     */
    if (activeIsViewOnly) return
    /**
     * 🔴 Now defence in depth, not live code, and deliberately left in place.
     *
     * 'signed-out' is itself a reason, so the refusal above fires first and this
     * branch is unreachable from Explore — which is correct: a signed-out visitor
     * no longer gets a draft form to press. (D-09 removes the placeless Explore
     * that was its only valid home; a draft typed about a NAMED place carries that
     * place's geoid, which migrateSignedOutDrafts rightly leaves alone and
     * canPostDraft then refuses as 'moved' — a dead end with text in it.)
     *
     * It stays because it is the only writer of cs_explore_resume_v2: deleting it
     * would delete the resume contract that markers already in members' storage
     * depend on. It becomes reachable only if a future caller passes a context in
     * which whyNoWrite answers null for an unauthenticated viewer — which it
     * cannot, since 'signed-out' is its first branch.
     */
    if (!isAuthenticated) {
      const parsed = parseDraftKey(key)
      if (parsed) writeResume({ ...parsed, at: Date.now() })
      window.location.assign(loginUrl)
      return
    }
    // Explore hands the draft over directly rather than us reading it back: in a private
    // window the write is refused silently, and reading back undefined used to surface as
    // "you're not in that community", which is wrong on both counts and loses the text.
    /**
     * 🔴 AUDIT — STAYS `slices`. NEVER `onScreenSlices`. This is the single most
     * dangerous line in Phase 17.
     *
     * It is the guard against the phase's loudest anti-goal — a post must not
     * land in the wrong jurisdiction — and pointing it at the place ON SCREEN
     * would make a draft postable BECAUSE somebody is looking at that place.
     * `check:composition` 16–21 cover the FUNCTION; nothing covers this CALL
     * SITE, so this comment is the only defence it has.
     */
    const verdict = canPostDraft(key, slices)
    if (!verdict.ok) {
      toast.error(verdict.reason === 'moved'
        ? 'That draft was written for a different place.'
        : "That draft belongs to a community you're not in now.")
      return
    }
    const tab = verdict.sliceType as TabKey
    if (tab !== activeTab) handleTabChange(tab)
    // Back to the member's own shard: a sibling is read-only, and the composer is hidden there.
    setViewingSlices((prev) => ({ ...prev, [tab]: null }))
    // The open thread belongs to the shard being left. Leaving it open would render a
    // sibling's post with isViewOnly cleared, offering a reply RLS can only reject.
    if (activePostIds[tab]) {
      setActivePostIds((prev) => ({ ...prev, [tab]: null }))
      // The URL closes with it, so a reload does not reopen the thread either.
      navigate('/')
    }
    setForumView('conversations')
    scrollToContentTop()
    panelRefFor(tab).current?.compose({
      title: draft.title,
      body: draft.body,
      topic,
      onPosted: () => writeDraft(key, null),
      onDraftChange: (values) => {
        const current = readDrafts()[key]
        if (current) writeDraft(key, { ...current, ...values, updatedAt: Date.now() })
      },
    })
  }, [isAuthenticated, loginUrl, slices, activeTab, activePostIds, handleTabChange, scrollToContentTop, navigate, activeIsViewOnly])

  // Restore scroll position after the new tab becomes visible
  useEffect(() => {
    requestAnimationFrame(() => {
      window.scrollTo({ top: scrollPositions.current[activeTab] ?? 0 })
    })
  }, [activeTab])

  const activeMode = feedModes[activeTab] ?? 'new'
  const showFeedForMember = isAuthenticated && !isLoading && !isAssigning && (hasJurisdiction || !!slices['unified'])
  /**
   * The real shell — tabs, rail, banner, Explore — for a member on their own
   * spaces OR for anyone looking at a place they named. There is nothing in
   * between any more: an observer gets a real place or the welcome screen (D-09).
   */
  // 🔴 Not while the first session check is pending (security audit F6-04): the
  // token is no longer read from storage at load, so every load waits on the
  // cookie check, and a place remembered in sessionStorage must not render the
  // shell's signed-out notices to a member who is about to be signed in.
  const showShell = !authLoading && (showFeedForMember || isVisiting)
  /**
   * "Showing content for Asheville · Change" — the member's most local space.
   *
   * 🔴 AUDIT — STAYS `slices`, **and is hidden while visiting**. It is about the
   * MEMBER'S OWN ADDRESS and its Change link goes to the accounts app; beside
   * another city's feed it is simply wrong, whichever slice set it is built
   * from. 17-05's place control says what is on screen instead. (For an observer
   * it is undefined anyway — they hold nothing — so this guard is for the member
   * who visits a place, which is 17-05's doing.)
   */
  const homeSlice = isVisiting ? undefined : (slices['city'] ?? slices['county'] ?? slices['state'])
  /**
   * The slice `PlaceStrip` names — the VISITED place's most local one, the
   * mirror of `homeSlice` above.
   *
   * 🔴 Most local, not the active tab. Somebody who named "Asheville" and then
   * pressed Federal is still looking at Asheville; a strip that followed the tab
   * would read "Looking at United States of America" and answer a question
   * nobody asked. The banner above it is the thing that follows the tab.
   */
  /**
   * 🔴 The last two are reached ONLY from the national space, and the chain is
   * why this is safe: `placeSlices` always sets `state`, so a visited place can
   * never fall past it. The national space has no city, county or state at all,
   * and without a tail here `PlaceStrip` would render its `own` branch — a bare
   * "Look at another place" link, with no amber strip saying where the visitor
   * is and, worse, no way back to the welcome screen. They would be stranded in
   * a scope they arrived in by clicking a link.
   */
  const visitedPlaceSlice = isVisiting
    ? (onScreenSlices['city'] ??
       onScreenSlices['county'] ??
       onScreenSlices['state'] ??
       onScreenSlices['federal'] ??
       onScreenSlices['unified'])
    : undefined
  // Volunteer is its own space, not a place — it keeps the forum alone, no Explore.
  const hasExplore = !isCommunityTab(activeTab)
  const effectiveView: ForumView = hasExplore ? forumView : 'conversations'

  return (
    <div className="flex flex-col min-h-screen bg-gray-50 dark:bg-gray-950">
      {/* Header — sticky, with fixed heights (h-16 / md:h-20) that the tab bar's and
          rail's sticky offsets below are measured against. Change them together. */}
      {/* Phones: one row, menu + brand left, controls right. md+: a three-column grid —
          Empowered Vote left, Civic Spaces centred, controls right. The two outer tracks
          are equal (1fr each), so the centre is the true centre of the bar, and grid
          tracks cannot overlap, so the brand can never sit on top of a control. */}
      <header className="sticky top-0 z-40 flex md:grid md:grid-cols-[1fr_auto_1fr] items-center justify-between gap-3 md:gap-6 h-16 md:h-20 px-4 md:px-8 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900">
        <div className="flex items-center gap-2 sm:gap-4 min-w-0">
          {/* Opens the nav rail as a drawer below lg, where it is not pinned. */}
          <button
            type="button"
            onClick={() => setNavDrawerOpen(true)}
            aria-label="Open navigation"
            aria-expanded={navDrawerOpen}
            className="lg:hidden -ml-1 w-9 h-9 flex items-center justify-center rounded-full text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          <a href="https://empowered.vote" className="hidden sm:flex flex-shrink-0 items-center">
            <img
              src={theme === 'dark' ? '/images/ev-logo-dark-bg.png' : '/images/ev-logo.png'}
              alt="Empowered Vote"
              className="h-9 w-auto"
            />
          </a>
          {/* Divider only while the brand sits beside the EV logo (sm to md). */}
          <div className="hidden sm:block md:hidden w-px h-7 bg-gray-200 dark:bg-gray-700" aria-hidden="true" />
        </div>

        {/* This app's mark — the same pin/chat-bubble symbol the nav rail uses for it.
            Below 430px the wordmark cannot fit beside the menu and every control (~424px
            needed), so phones that narrow show the mark alone; the name stays in the
            accessible text, and the logo is never truncated or drawn over the bell. */}
        <h1 className="flex flex-1 md:flex-none items-center gap-2 min-w-0 md:justify-center text-lg md:text-xl font-extrabold tracking-tight whitespace-nowrap">
          <CivicSpacesMark className="h-7 w-7 md:h-8 md:w-8 flex-shrink-0" />
          <span className="sr-only min-[430px]:not-sr-only">
            <span className="text-brand dark:text-brand-light">Civic</span>{' '}
            <span className="text-brand-coral-text dark:text-brand-coral">Spaces</span>
          </span>
        </h1>

        {/* Theme and account are always reachable; the social icons need a session. */}
        <div className="flex items-center justify-end gap-0.5 sm:gap-2 flex-shrink-0">
          {isAuthenticated && (
            <>
            {/* Moderator shield icon — moderators only */}
            {isModerator && (
              <button
                onClick={() => setModQueueOpen(true)}
                className="p-2 rounded-full hover:bg-gray-100 text-gray-600"
                aria-label="Moderation queue"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
                </svg>
              </button>
            )}

            {/* Notification bell */}
            <NotificationBell
              onNavigateToSliceThread={handleNotificationNavigate}
            />

            {/* Friends icon — below lg only; the pinned rail carries it from lg up */}
            <button
              onClick={() => setActivePanel(activePanel === 'friends' ? null : 'friends')}
              aria-label="Friends"
              className={`lg:hidden w-9 h-9 flex items-center justify-center rounded-full transition-colors ${
                activePanel === 'friends'
                  ? 'bg-brand-muted text-brand'
                  : 'text-gray-600 hover:text-gray-700 hover:bg-gray-100'
              }`}
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-5 w-5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.75}
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"
                />
              </svg>
            </button>

            {/* Directory icon — below lg only, like Friends */}
            <button
              onClick={() => setActivePanel(activePanel === 'directory' ? null : 'directory')}
              aria-label="Member Directory"
              className={`lg:hidden w-9 h-9 flex items-center justify-center rounded-full transition-colors ${
                activePanel === 'directory'
                  ? 'bg-brand-muted text-brand'
                  : 'text-gray-600 hover:text-gray-700 hover:bg-gray-100'
              }`}
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-5 w-5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.75}
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
            </button>
            </>
          )}
          <ThemeToggle theme={theme} onToggle={toggleTheme} />
          <ProfileMenu isAuthenticated={isAuthenticated} isLoading={authLoading} loginUrl={loginUrl} />
        </div>
      </header>

      {/* Content */}
      <main className="flex flex-col flex-1 bg-gray-50 dark:bg-gray-950">
        {authLoading && (
          <div className="flex flex-1 items-center justify-center text-gray-500 text-sm">
            Loading&hellip;
          </div>
        )}

        {/* 🔴 The welcome screen, and NOTHING behind it (D-09).
            What stood here was one grey sentence, one button, and the `geoid:
            null` ExploreView — "WELCOME TO YOUR CIVIC SPACE / Discover what's
            happening in your community" addressed to someone in nobody's
            community, "Nothing is on the public calendar FOR YOUR AREA right
            now" said to a visitor who has none, and five reserved rooms
            promising what "this space becomes" to someone who has no space.
            Chris: "an explore of a blank space which doesn't make a ton of
            sense". An observer now looks at a REAL place or at this screen.
            Nothing in between.

            Once a place is named, `showShell` renders the real shell below and
            this branch stands down — hence `!isVisiting`. */}
        {!authLoading && !isAuthenticated && !isVisiting && (
          <WelcomeScreenV2 loginUrl={loginUrl} onResolved={enterPlace} />
        )}

        {/* The member-state screens all stand down while a place is on screen:
            the place is what the viewer asked for, and "Loading your slices…"
            above another city's banner describes nothing they can see. */}
        {isAuthenticated && (isLoading || (wouldPromptForAddress && ownPlaceLoading)) && !isVisiting && (
          <div className="flex flex-1 items-center justify-center text-gray-500 text-sm">
            Loading your slices&hellip;
          </div>
        )}

        {isAuthenticated && !isLoading && isAssigning && !isVisiting && (
          <div className="flex flex-1 items-center justify-center text-gray-500 dark:text-gray-500 text-sm">
            Setting up your civic spaces&hellip;
          </div>
        )}

        {/* Only a viewer with no place on their account reaches this now: one with a place
            is shown it through `homePlace`, which makes `isVisiting` true. */}
        {wouldPromptForAddress && !ownPlaceLoading && !isVisiting && (
          <LocationPrompt />
        )}

        {showShell && (
          <>
            {/* Below lg the nav rail is a drawer, so the tab bar carries navigation. */}
            <div className="lg:hidden">
              <SliceTabBar
                activeTab={activeTab}
                onTabChange={handleTabChange}
                slices={onScreenSlices}
                communities={communities}
              />
            </div>

            {/* Nav rail + content. The whole page scrolls; the rail is pinned from lg up. */}
            <div
              className={`grid grid-cols-1 ${navCollapsed ? 'lg:grid-cols-[4rem_minmax(0,1fr)]' : 'lg:grid-cols-[240px_minmax(0,1fr)]'} gap-3 md:gap-4 p-3 md:p-4 items-start`}
            >
              {/* Sticky under the header (5rem + the 1rem page padding), scrolling on its
                  own when it is taller than the window. */}
              <div className="hidden lg:block sticky top-24 h-[calc(100vh-7rem)]">
                <NavSidebar
                  activeTab={activeTab}
                  onTabChange={handleTabChange}
                  slices={onScreenSlices}
                  communities={communities}
                  isModerator={!!isModerator}
                  isAuthenticated={isAuthenticated}
                  isVisitingPlace={isVisiting}
                  activePanel={activePanel}
                  onTogglePanel={handleTogglePanel}
                  onOpenModQueue={() => setModQueueOpen(true)}
                  theme={theme}
                  collapsed={navCollapsed}
                  onToggleCollapsed={toggleNavCollapsed}
                />
              </div>

              <div className="min-w-0 flex flex-col gap-3 md:gap-4">
                {/* Banner — scrolls away with the page */}
                {activeSlice && (
                  <div className="rounded-2xl border border-gray-200/60 dark:border-white/[0.06] shadow-sm">
                    <ActiveHeroBanner
                      slice={activeSlice}
                      fallbackName={activeTabLabel}
                      communityIconUrl={activeCommunity?.iconUrl ?? null}
                      viewingSliceId={activeViewing?.id ?? activeSlice.id}
                      nextElection={nextElection}
                      isSampleData={isSyntheticUserId(userId)}
                    />
                  </div>
                )}

                {/* 🔴 The place control, UNDER the banner rather than inside it.
                    The banner names where you are; this changes it; SliceSelector
                    nests below as "which shard of it". It is absent on Volunteer,
                    which is correct — Volunteer is not a place. See
                    PlaceStrip.tsx for the three positions this is not in.

                    🔴 THIS MOUNT IS THE ONLY WAY A SIGNED-IN MEMBER REACHES
                    `enterPlace`. The welcome screen's picker is the other entry
                    point and it renders only for `!isAuthenticated`, so deleting
                    this mount does not merely remove a control — it removes the
                    whole "look at another place" capability for every member,
                    silently, while `tsc -b` and the build stay green. That is
                    exactly what happened once already (PR #133, 2026-10-28), and
                    `npm run check:place-entry` is what caught it. Removing the
                    strip means giving members another door, not no door. */}
                {hasExplore && (
                  <PlaceStrip
                    visitedSlice={visitedPlaceSlice}
                    visitedFallback={visitedPlaceSlice ? levelLabelFor(visitedPlaceSlice.sliceType) : ''}
                    homeSlice={homeSlice}
                    homeFallback={homeSlice ? levelLabelFor(homeSlice.sliceType) : ''}
                    open={placePickerOpen}
                    onOpenChange={setPlacePickerOpen}
                    isAuthenticated={isAuthenticated}
                    onResolved={enterPlace}
                    onLeave={isOnHomePlace ? undefined : leavePlace}
                  />
                )}

                {/* The negative margin cancels the column gap: the marker is only a position. */}
                <div ref={contentTopRef} className="-mt-3 md:-mt-4" aria-hidden="true" />

                {/* Tab bar — sticks under the header. Explore / Conversations first; the
                    forum's own controls (slice pill, sort, search, Post) only in Conversations. */}
                <div ref={tabBarRef} className="sticky top-16 md:top-20 z-30 -my-1 py-2 bg-gray-50/95 dark:bg-gray-950/95 backdrop-blur-sm">
                  {/* Phones: view switch + sort on one row, pill + search below, so the stuck
                      bar stays two rows tall. Only the sort tabs scroll sideways — the pill
                      stays outside the scroller, which would otherwise clip its dropdown menu. */}
                  <div className="flex flex-wrap md:flex-nowrap items-center gap-2">
                    {hasExplore && (
                      <div className="order-1 md:order-none flex-shrink-0">
                        <ForumViewTabs view={forumView} onChange={handleForumViewChange} />
                      </div>
                    )}
                    {effectiveView === 'conversations' && (
                      <>
                        {hasExplore && (
                          <div className="hidden md:block w-px h-5 bg-gray-200 dark:bg-white/10 flex-shrink-0" aria-hidden="true" />
                        )}
                        {/* 🔴 `!isVisiting`, and this guard lives OUTSIDE the
                            FEED_TABS map — so the feed guard below never reached
                            it. Two things go wrong without it. The control calls
                            useSiblingSlices, which is a live PostgREST query on
                            `slices` filtered by the VISITED geoid; and it offers
                            to switch shards of a jurisdiction the viewer does not
                            hold, captioned "This is the only slice in Portland so
                            far". The hook now bails on a `place:` sentinel too —
                            both are needed, because NOT QUERYING and NOT OFFERING
                            are different requirements, and shipping only the hook
                            bail is silent on the network and still wrong on
                            screen. */}
                        {!isVisiting && activeSlice && FEED_TABS.includes(activeTab as (typeof FEED_TABS)[number]) && (
                          <div className="order-3 md:order-none min-w-0">
                            <ActiveSliceSelector
                              slice={activeSlice}
                              fallbackName={activeTabLabel}
                              viewingSliceId={activeViewing?.id ?? activeSlice.id}
                              onSelect={(sib) => handleViewSlice(activeTab, sib, activeSlice.id)}
                            />
                          </div>
                        )}
                        {/* 🔴 `!isVisiting` for the same reason as the search
                            beside it: New / Top sorts the posts a feed has
                            loaded, and while visiting a place there is no feed —
                            an honest empty state stands in its place. A sort
                            control over nothing is a control that works and
                            looks broken. */}
                        {!isVisiting && (
                        <div className="order-2 md:order-none flex-1 md:flex-none min-w-0 overflow-x-auto md:overflow-visible">
                        <FeedTabs
                          mode={activeMode}
                          onChange={(mode) => {
                            setFeedModes((prev) => ({ ...prev, [activeTab]: mode }))
                            scrollToContentTop()
                          }}
                        />
                        </div>
                        )}
                        {/* Search lives with the feed it filters (it only searches the posts
                            loaded below), not in the global header. Beside the pill on phones;
                            inline before Post from md, sticking with the bar as you scroll. */}
                        {/* 🔴 `!isVisiting`, same bar, same outside-the-map
                            blind spot. It filters the posts a feed has loaded,
                            and while visiting a place the feed below renders no
                            posts at all — so it is a control that works
                            perfectly and looks broken. */}
                        {!isVisiting && activeSlice && (
                          <ActiveFeedSearch
                            slice={activeSlice}
                            fallbackName={activeTabLabel}
                            value={searchQuery}
                            onChange={setSearchQuery}
                            className="order-4 md:order-none flex-1 min-w-[9rem] md:min-w-0 md:max-w-xs md:ml-auto"
                          />
                        )}
                        {/* Hidden, not disabled, while view-only: RLS rejects an insert into a
                            slice the member is not in (CLAUDE.md). Phones keep the FAB. */}
                        {!activeIsViewOnly && (
                          <div className="hidden md:block flex-shrink-0">
                            <PostButton onClick={() => panelRefFor(activeTab).current?.compose()} />
                          </div>
                        )}
                      </>
                    )}
                    {/* The right sidebar's toggle sits at the bar's far end, above the
                        column it controls, and stays put whether the column is open or
                        not. md up only: below that SidebarMobile collapses on its own. */}
                    {/* "Showing content for Asheville, NC · Change", side by side with
                        the sidebar toggle. md up; phones get it under the banner in
                        PlaceStrip. Change opens the picker there. Absent while
                        visiting — the amber strip says where you are then. */}
                    {hasExplore && homeSlice && (
                      // Card + toggle together take the sidebar track's own width rule,
                      // so their left edge lines up with the boxes below: the track,
                      // less the toggle (2rem) and the bar's gap (0.5rem). The bar spans
                      // the same container as the content grid, so 26% resolves alike.
                      <div className={`hidden md:block flex-shrink-0 md:w-[calc(clamp(17rem,26%,20rem)-2.5rem)] ${effectiveView === 'conversations' ? '' : 'md:ml-auto'}`}>
                        <HomeLocationCard
                          slice={homeSlice}
                          fallback={levelLabelFor(homeSlice.sliceType)}
                          expanded={placePickerOpen}
                          onChange={() => setPlacePickerOpen((v) => !v)}
                          compact
                        />
                      </div>
                    )}
                    {!isCommunityTab(activeTab) && (
                      <div className={`hidden md:block ${hasExplore && homeSlice ? '' : 'md:ml-auto'} flex-shrink-0`}>
                        <PanelToggle side="right" collapsed={sidebarCollapsed} onToggle={toggleSidebarCollapsed} label="sidebar" />
                      </div>
                    )}
                  </div>
                </div>

                <div className={`grid ${contentGridCols} gap-3 md:gap-4 items-start`}>
                  {/* Feed column */}
                  <div className="relative min-w-0 flex flex-col gap-3">
                    <SidebarMobile
                      repsData={repsData}
                      activeTab={activeTab}
                      events={activeSlice && (
                        <ActiveEventsWidget slice={activeSlice} fallbackName={activeTabLabel} stateSlice={onScreenSlices['state']} userId={userId} />
                      )}
                    />

                    {/* Explore — CSS-hidden rather than unmounted while Conversations is
                        showing, so its open topic and selections survive the round trip.
                        The Volunteer tab does unmount it (hasExplore): that space has no
                        Explore at all, and exploreStorage restores the selections on return. */}
                    {hasExplore && (
                      <div
                        id={FORUM_VIEW_PANEL_ID.explore}
                        role="tabpanel"
                        aria-labelledby={`${FORUM_VIEW_PANEL_ID.explore}-tab`}
                        className={effectiveView === 'explore' ? 'flex flex-col' : 'hidden'}
                      >
                        {activeSlice ? (
                          <ActiveExplore
                            activeSlice={activeSlice}
                            /* 🔴 The MEMBER's own, deliberately — ExploreView checks
                               a stored draft key against it. Never onScreenSlices. */
                            slices={slices}
                            onScreenSlices={onScreenSlices}
                            stateSlice={onScreenSlices['state']}
                            userId={userId}
                            isAuthenticated={isAuthenticated}
                            loginUrl={loginUrl}
                            destinationEnabled={!isVisiting}
                            /* 🔴 AUDIT — FOLLOWS `onScreenSlices`. The featured
                               card borrows a credited place photo from another
                               of the slices on screen; borrowing the MEMBER's
                               own city's photo for another city's page is the
                               Asheville-skyline-under-the-Capitol bug this
                               function was written to stop, one level out. */
                            photoSlice={photoSliceFor(onScreenSlices, activeSlice, activeTab)}
                            answeredCompassTopicIds={compass.answeredTopicIds}
                            compassLevelFlags={compassLevelFlags}
                            isViewOnly={activeIsViewOnly}
                            noWriteReason={activeNoWriteReason}
                            viewingSliceIndex={activeViewing?.siblingIndex}
                            /* 🔴 While visiting, the way out is leavePlace — not a
                               shard switch, because there is no own shard here to
                               go back to. 17-02 built the 'other-place' notice with
                               its control absent and 17-04 left it that way, both
                               deliberately, because there was no handler yet; this
                               is it. A notice that explains a state and offers no
                               way out is the stranding failure research Pitfall 8
                               describes for the sibling case.
                               ReadOnlyNotice only surfaces this control on the
                               'other-place' and 'sibling-shard' branches, so a
                               signed-out visitor — whose reason is 'signed-out' —
                               still gets sign-in and nothing else, which is right:
                               "Back to my spaces" would name spaces they have not
                               got. Their way out is the strip. */
                            /* 🔴 …and only for a viewer WITH spaces to go back to. A basic
                               account on its own home place (and one visiting a place it
                               named) holds none: the control would name spaces it has not
                               got, and leaving the home place lands on the same place. Same
                               rule as `offersReturnToOwnSpaces` in writeAccess.ts. */
                            onReturnToOwnSlice={isVisiting ? (hasOwnSpaces ? leavePlace : undefined) : () =>
                              handleViewSlice(activeTab, { id: activeSlice.id, siblingIndex: activeSlice.siblingIndex, memberCount: activeSlice.memberCount ?? 0 }, activeSlice.id)
                            }
                            onStartConversation={handleStartConversation}
                            onScrollTop={scrollToContentTop}
                            onGoToView={handleForumViewChange}
                            whatsNewInSidebar={!sidebarCollapsed}
                          />
                        ) : (
                          <ExploreView
                            sliceType={activeTab}
                            geoid={null}
                            destination={null}
                            isAuthenticated
                            /* 🔴 The real answer — which is 'no-slice' here, because
                               there is no slice at this level to be a member of.
                               This used to read `isViewOnly={false}`, annotated
                               "activeIsViewOnly is false here by construction (it
                               requires activeSlice); said outright so a later refactor
                               cannot make it true without noticing". That comment was
                               an accurate description of the BUG: requiring activeSlice
                               is exactly the fail-open, and "no slice here" is precisely
                               the state where a write must not be offered. */
                            isViewOnly={activeIsViewOnly}
                            noWriteReason={activeNoWriteReason}
                            slices={slices}
                            answeredCompassTopicIds={compass.answeredTopicIds}
                            compassLevelFlags={compassLevelFlags}
                            onStartConversation={handleStartConversation}
                            onScrollTop={scrollToContentTop}
                            whatsNewInSidebar={!sidebarCollapsed}
                            onGoToView={handleForumViewChange}
                          />
                        )}
                      </div>
                    )}

                    {/* All FEED_TABS feeds mounted simultaneously — CSS hidden preserves the
                        React Query cache; AppShell restores each tab's scroll position. */}
                    <div
                      id={FORUM_VIEW_PANEL_ID.conversations}
                      role={hasExplore ? 'tabpanel' : undefined}
                      aria-labelledby={hasExplore ? `${FORUM_VIEW_PANEL_ID.conversations}-tab` : undefined}
                      className={effectiveView === 'conversations' ? 'flex flex-col gap-3' : 'hidden'}
                    >
                    {/* 🔴 ONE MAP, AND THE DECISION IS PER TAB, NOT PER VISIT.
                        It used to be `isVisiting ? honestCard : feeds`, which
                        gated the whole surface on a NAVIGATION state — and so told
                        a member looking at their own county that the conversations
                        there belong to someone else. The question is per slice:
                        does the row on screen belong to the viewer?

                        `onScreenSlices` answers it. Off a visit it IS `slices`, so
                        every id is real and every tab gets its feed, exactly as
                        before. On a visit, a level the viewer holds carries their
                        REAL row (see placeSlices) and a level they do not still
                        carries a `place:` sentinel — which is the one case that
                        must not mount a panel.

                        🔴 Why a sentinel must not: mounting a panel for one would
                        query PostgREST with the visited geoid, and a SIGNED-IN
                        member on another city gets a 200 with zero rows from RLS,
                        which renders as "nobody has said anything here" — a false
                        statement delivered silently. One honest state instead. */}
                    {FEED_TABS.map((tabKey) => {
                      const slice = onScreenSlices[tabKey]
                      if (!slice) return null
                      const isShown = activeTab === tabKey

                      if (isPlaceSentinelId(slice.id)) {
                        const viewedHere = { id: slice.id, sliceType: slice.sliceType, geoid: slice.geoid }
                        const reason = whyNoWrite({
                          viewed: viewedHere,
                          ownedSliceIds,
                          ownedPlaceKeys,
                          isAuthenticated,
                        })

                        /* 🔴 Phase 18. The same question the rest of the shell asks, asked
                           by the same function: may this viewer READ here? For the five
                           public types the answer is now yes for everyone, with or without
                           an account, so the honest card below is replaced by the actual
                           conversation. For volunteer — and for whatever private types
                           follow it — nothing changed and the card still stands.

                           🔴 It is canReadConversationsIn and NOT `reason === null`. Reading
                           and writing are different questions and this is precisely where
                           they diverge: every viewer here has a non-null `reason`, because
                           nobody may WRITE in a place they do not live in. Keying the feed
                           on the write gate would hide the public square from everybody. */
                        const canRead = canReadConversationsIn({
                          viewed: viewedHere,
                          ownedSliceIds,
                          ownedPlaceKeys,
                          isAuthenticated,
                        })

                        if (canRead) {
                          return (
                            <div key={tabKey} className={isShown ? 'flex flex-col gap-3' : 'hidden'}>
                              {/* 🔴 NO ReadOnlyNotice here. The panel renders one itself
                                  whenever isViewOnly is set, and a second copy beside it
                                  shipped two identical banners stacked — caught only by
                                  looking at the four-way shoot, because a component that
                                  renders correctly twice fails no assertion. The notice is
                                  about WRITING, which this phase did not open. The way out is
                                  passed down so the notice is rendered once, there. The gate is
                                  `offersReturnToOwnSpaces` in writeAccess.ts, which needs BOTH
                                  the reason and `hasOwnSpaces`: "Back to my spaces" names
                                  spaces a signed-out visitor has not got, and an Inform account
                                  has not got them either while sharing the visiting member's
                                  reason. AppShell hands over the data; the notice applies the
                                  rule, so there is one rule. */}
                              <SliceFeedPanel
                                sliceId={slice.id}
                                onReturnToOwnSlice={leavePlace}
                                hasOwnSpaces={hasOwnSpaces}
                                publicPlace={{ sliceType: slice.sliceType, geoid: slice.geoid }}
                                isActive={isShown}
                                isViewOnly
                                noWriteReason={reason}
                                activePostId={activePostIds[tabKey] ?? null}
                                onNavigateToThread={(postId) => handleNavigateToThread(tabKey, postId)}
                                scrollToLatest={scrollToLatestMap[tabKey] ?? false}
                                sort={feedModes[tabKey] ?? 'new'}
                                searchQuery={activeTab === tabKey ? searchQuery : ''}
                                panelRef={panelRefFor(tabKey)}
                              />
                            </div>
                          )
                        }

                        return (
                          <div key={tabKey} className={isShown ? 'flex flex-col gap-3' : 'hidden'}>
                            {/* The same way out as Explore's notice, on the surface a
                                member reaches by pressing Conversations. Only the
                                'other-place' branch renders the control. */}
                            <ReadOnlyNotice
                              reason={reason}
                              surface="feed"
                              loginUrl={isAuthenticated ? undefined : loginUrl}
                              onReturnToOwnSlice={hasOwnSpaces ? leavePlace : undefined}
                            />
                            {/*
                              🔴 THE FAIL-CLOSED FALLBACK, and as of Phase 18 it is
                              UNREACHABLE — deliberately kept, not dead weight.

                              `FEED_TABS` is ['city','county','state','federal','unified'],
                              which is exactly `PUBLIC_SLICE_TYPES`, so `canRead` above is
                              true for every tab that can get here and the feed renders
                              instead. This branch becomes live again the moment those two
                              lists stop matching — a private space type added to FEED_TABS,
                              or a type removed from the allowlist. Both are things someone
                              will do, and on that day this is what they get: a sentence
                              that is true, rather than an empty feed, which reads as
                              "nobody has said anything here" and is a lie told silently.

                              So the copy is written for a PRIVATE space, which is the only
                              kind that can reach it. It no longer says "nobody has joined
                              yet": that was Phase 17 being unable to read `slices` and
                              refusing to pretend otherwise. The feed path can ask now, and
                              does — see usePublicSlice.
                            */}
                            <div className="rounded-2xl border border-gray-200/60 dark:border-white/[0.06] bg-white dark:bg-gray-900 shadow-sm p-5 flex flex-col gap-3">
                              <h3 className="text-base font-bold tracking-tight text-gray-900 dark:text-gray-100">
                                This space is for its members
                              </h3>
                              <p className="text-sm leading-relaxed text-gray-600 dark:text-gray-300">
                                Most civic spaces are open to read — anyone can follow what a city,
                                county, state or national community is discussing. This one is not:
                                its conversations are visible to the people who belong to it.
                              </p>
                              <p className="text-sm leading-relaxed text-gray-600 dark:text-gray-300">
                                A Connected account with an address set opens the civic spaces
                                where you live, and you can be the first voice in them.
                              </p>
                            </div>
                          </div>
                        )
                      }

                      /* 🔴 No sibling override while visiting, for the same reason
                         `activeViewing` is null there: a SiblingSlice carries no
                         geoid, so pairing one with a visited place's slice would
                         make a viewed id from one place and a geoid from another.
                         The viewer sees their own shard of their own jurisdiction,
                         which is what they came back to. */
                      const viewing = isVisiting ? undefined : viewingSlices[tabKey]
                      /* 🔴 The SAME function the active tab asks, asked again per tab —
                         not a second expression that can drift from the first. This was
                         `!!viewing && viewing.id !== slice.id`, a copy of the fail-open
                         rule; a boolean computed here can say "gated" but can never say
                         WHY, which is what the notice below needs. */
                      const { isViewOnly, reason: noWriteReason } = writeGate(
                        whyNoWrite({
                          viewed: { id: viewing?.id ?? slice.id, sliceType: slice.sliceType, geoid: slice.geoid },
                          ownedSliceIds,
                          ownedPlaceKeys,
                          isAuthenticated,
                        }),
                        writeRefused,
                        isSuspended,
                      )
                      const mode = feedModes[tabKey] ?? 'new'
                      return (
                        <div key={tabKey} className={isShown ? 'flex flex-col' : 'hidden'}>
                          <NamedFeedPanel
                            slice={slice}
                            sliceId={viewing?.id ?? slice.id}
                            isViewOnly={isViewOnly}
                            noWriteReason={noWriteReason}
                            viewingSliceIndex={viewing?.siblingIndex}
                            ownSliceIndex={slice.siblingIndex}
                            onReturnToOwnSlice={() =>
                              handleViewSlice(tabKey, { id: slice.id, siblingIndex: slice.siblingIndex, memberCount: slice.memberCount ?? 0 }, slice.id)
                            }
                            activePostId={activePostIds[tabKey] ?? null}
                            onNavigateToThread={(postId) => handleNavigateToThread(tabKey, postId)}
                            scrollToLatest={scrollToLatestMap[tabKey] ?? false}
                            sort={mode}
                            searchQuery={activeTab === tabKey ? searchQuery : ''}
                            panelRef={panelRefFor(tabKey)}
                          />
                        </div>
                      )
                    })}

                    {/* The active community's feed.
                        🔴 ONLY THE ACTIVE ONE IS MOUNTED, deliberately breaking the
                        mount-everything pattern the five geographic tabs use above. That
                        pattern preserves scroll position and the query cache across tab
                        switches, and it costs one mounted panel per tab — fine at five,
                        not at the thousands of communities this is being built for. The
                        price is scroll position across community switches, which is the
                        right thing to give up. See design §7.6. */}
                    {!isVisiting && activeCommunity && activeCommunitySlice && (
                      <div className="flex flex-col gap-3">
                        {/* The team's quick starts — EV's own, keyed on the SLUG (an
                            identifier) rather than the name (a row value that may change).
                            Hidden while a thread is open, like the feed itself, so a
                            conversation gets the whole column. */}
                        {activeCommunity.slug === EV_VOLUNTEERS_SLUG && !activePostIds[activeTab] && (
                          <VolunteerHub onCompose={(request) => panelRefFor(activeTab).current?.compose(request)} />
                        )}
                        {/* The Manage tab, for a moderator of THIS community and
                            nobody else. Hidden while a thread is open, like the
                            quick starts above — a conversation gets the column.
                            🔴 Hiding it is courtesy, not authorisation: every
                            call it makes is re-checked inside its own DEFINER
                            under current_user_id(). */}
                        {/* 🔴 FOR EVERY MEMBER, not only moderators. Design §8.1
                            lists "How communities work" beside Invitations and
                            Leave -- a MEMBER surface. It shipped as a private
                            function inside InvitationCard, so someone who
                            accepted and later wanted to re-read the terms had
                            nowhere to go: the card was gone. */}
                        {!activePostIds[activeTab] && (
                          <CommunityGovernance
                            communityId={activeCommunity.id}
                            userId={userId}
                          />
                        )}
                        {activeCommunity.isModerator && !activePostIds[activeTab] && (
                          <CommunityManage
                            community={activeCommunity}
                            sliceType={activeCommunitySlice.sliceType}
                            userId={userId}
                          />
                        )}
                        {/* 🔴 The ONLY gate Volunteer has. A member is always a member of
                            their own volunteer slice, so whyNoWrite answers null here and this
                            panel has never been passed isViewOnly at all — which makes it the
                            one surface a refused write would otherwise never reach, and the
                            reason writeGate is a function rather than `|| writeRefused` typed
                            out at each call site.
                            🔴 And it goes through writeGate NOW rather than carrying a bare
                            `writeRefused`: that expression was the drift this comment warned
                            about, and it is what would have left Volunteer the one surface a
                            SUSPENDED member could still write in. Two inputs already; a third
                            arrived, and a hand-written `||` here would have missed it. */}
                        <SliceFeedPanel
                          sliceId={activeCommunitySlice.id}
                          /* 🔴 ONLY WHERE THIS VIEWER MODERATES THIS COMMUNITY, and
                             null everywhere else -- including every geographic
                             panel above, which has no community to moderate.
                             It turns on the per-post Remove affordance; the
                             authorisation is community_remove_post's own body. */
                          moderatedCommunityId={activeCommunity.isModerator ? activeCommunity.id : null}
                          isViewOnly={writeGate(null, writeRefused, isSuspended).isViewOnly}
                          activePostId={activePostIds[activeTab] ?? null}
                          onNavigateToThread={(postId) => handleNavigateToThread(activeTab, postId)}
                          scrollToLatest={scrollToLatestMap[activeTab] ?? false}
                          sort={feedModes[activeTab] ?? 'new'}
                          searchQuery={searchQuery}
                          panelRef={panelRefFor(activeTab)}
                        />
                      </div>
                    )}
                    </div>
                  </div>

                  {/* Sidebar column — hidden below md, on Volunteer, and while collapsed. It
                      stays mounted when collapsed so its widgets keep their state. It scrolls
                      with the page. `relative` makes it the containing block for absolute
                      descendants, so nothing inside can resolve against the viewport. */}
                  <div className={`${showSidebar ? 'hidden md:flex' : 'hidden'} relative min-w-0 flex-col`}>
                    <Sidebar
                      repsData={repsData}
                      activeTab={activeTab}
                      events={activeSlice && (
                        <ActiveEventsWidget slice={activeSlice} fallbackName={activeTabLabel} stateSlice={onScreenSlices['state']} userId={userId} />
                      )}
                      whatsNew={effectiveView === 'explore' && <WhatsNewCard onGoTo={handleForumViewChange} />}
                    />
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </main>

      {/* Nav drawer — the rail below lg, where it is not pinned */}
      {navDrawerOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setNavDrawerOpen(false)}
            className="absolute inset-0 bg-black/40"
          />
          <div className="relative w-72 max-w-[85vw] h-full bg-white dark:bg-gray-900 border-r border-gray-200 dark:border-gray-800 shadow-xl">
            <NavSidebar
              variant="drawer"
              activeTab={activeTab}
              onTabChange={handleTabChange}
              slices={onScreenSlices}
              communities={communities}
              isModerator={!!isModerator}
              isAuthenticated={isAuthenticated}
              isVisitingPlace={isVisiting}
              activePanel={activePanel}
              onTogglePanel={handleTogglePanel}
              onOpenModQueue={() => {
                setModQueueOpen(true)
                setNavDrawerOpen(false)
              }}
              theme={theme}
            />
          </div>
        </div>
      )}

      {/* Friends panel overlay — a session's, never a visitor's. */}
      {isAuthenticated && activePanel === 'friends' && (
        <FriendsList
          onClose={() => setActivePanel(null)}
          onOpenDirectory={() => setActivePanel('directory')}
        />
      )}

      {/* Member Directory panel overlay.
          🔴 Gated on the session, and on `slices` — the MEMBER's own, never the
          place on screen. It reads civic_spaces.slice_members, the user_id x
          slice_id join, which is "which person lives in which jurisdiction" and
          the single most sensitive thing in the schema (research Q2.6; ADR
          0007's location floor exists for it). The entry points are gated rather
          than the query being left to fail: a query that fails is a query that
          was sent. */}
      {isAuthenticated && activePanel === 'directory' && (
        <MemberDirectory
          sliceId={slices[activeTab as SliceType]?.id ?? null}
          sliceLabel={activeTabLabel || null}
          onClose={() => setActivePanel(null)}
        />
      )}

      {/* Moderation queue overlay */}
      {modQueueOpen && <ModeratorQueue onClose={() => setModQueueOpen(false)} />}
    </div>
  )
}
