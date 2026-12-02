/**
 * THROWAWAY visual harness for HeroBanner — not part of the app.
 *
 * The hero only renders for a signed-in member with slices, and useAuth hardcodes
 * the login redirect to production, so the banner cannot be reached on localhost by
 * clicking. This page mounts HeroBanner directly with real bannerFor() output so the
 * light/dark x desktop/mobile check can run without credentials.
 *
 * Served at /banner-harness.html in dev only; `vite build` never sees it.
 */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../index.css'
import { HeroBanner } from '../components/HeroBanner'
import { bannerFor } from '../lib/banners'
import { forecastUrlFor } from '../lib/forecastLink'
import type { NextElection } from '../hooks/useNextElection'
import type { CurrentWeather } from '../hooks/useCurrentWeather'
import type { SliceType } from '../types/database'

// The real NC answer, captured 2026-09-24 (see MOCK_ELECTIONS). Harness-only.
const NC_GENERAL: NextElection = { name: 'NC 2026 Statewide General', date: '2026-11-03' }

type Case = {
  label: string
  sliceType: SliceType
  geoid: string
  name: string
  level: string
  election: NextElection | null | undefined
  viewOnly?: boolean
  /** Fixture counts, sized to stress the chips (3,000 must not clip or overlap). */
  members?: number
  population?: number
  weather?: CurrentWeather
  /**
   * This case exists to exercise the no-image path, so `bannerFor()` MUST return null
   * for it. The harness says so on screen when it does not, because the only thing that
   * has ever broken this case is the catalog growing over its geoid — twice now, silently.
   */
  expectNoBanner?: boolean
}

const CASES: Case[] = [
  { label: 'City — Asheville (curated) · 3,000 members, population, weather, election', sliceType: 'city', geoid: '3702140', name: 'Asheville', level: 'City', election: NC_GENERAL, members: 3000, population: 94589, weather: { tempF: 64, summary: 'Mostly Cloudy', forecastUrl: 'https://forecast.weather.gov/' } },
  { label: 'City — Santa Monica (curated) · viewing a sibling slice', sliceType: 'city', geoid: '0670000', name: 'Santa Monica', level: 'City', election: undefined, viewOnly: true, members: 980 },
  // Still uncovered as a CITY geoid even after 2026-11-17: Essentials keys
  // Indianapolis on 18097 (Marion County), so 1836003 resolves to nothing.
  { label: 'City — uncovered geoid · NO election on file', sliceType: 'city', geoid: '1836003', name: 'Indianapolis', level: 'City', election: null },
  // The case the 2026-11-17 refresh was for: a place the member does not live in.
  { label: 'City — Reno (added 2026-11-17) · a visited place, not the member’s own', sliceType: 'city', geoid: '3260600', name: 'Reno', level: 'City', election: undefined, viewOnly: true, population: 264165 },
  // FOCUS cases (2026-11-28). Indio's band sits at the TOP ('50% 0%') so the word "Indio" on
  // the sign stays in view; Palm Desert's sits LOW ('50% 74%') to keep the street. If either
  // renders centred, the focus is not reaching the <img>.
  { label: 'City — Indio · focus 50% 0% (band at the top: the "Indio" lettering must show)', sliceType: 'city', geoid: '0636448', name: 'Indio', level: 'City', election: undefined },
  { label: 'City — Palm Desert · focus 50% 74% (band low: the street must show)', sliceType: 'city', geoid: '0655184', name: 'Palm Desert', level: 'City', election: undefined },
  { label: 'State — Indiana', sliceType: 'state', geoid: '18', name: 'Indiana', level: 'State', election: NC_GENERAL },
  { label: 'State — California (v2 crop)', sliceType: 'state', geoid: '06', name: 'California', level: 'State', election: undefined },
  { label: 'Federal', sliceType: 'federal', geoid: 'US', name: 'United States of America', level: 'Federal', election: NC_GENERAL },
  { label: 'County — Palm Beach', sliceType: 'county', geoid: '12099', name: 'Palm Beach County', level: 'County', election: NC_GENERAL },
  // One of the 92 Indiana counties (2026-12-02), here to keep a county `focus` on screen:
  // at the default centre this crop loses the shopfronts to the roofline and the flat sky.
  { label: 'County — Allen, IN · focus 50% 83% (band low: the shopfronts and sidewalk must show, not sky)', sliceType: 'county', geoid: '18003', name: 'Allen County', level: 'County', election: undefined },
  // 🔴 THIS CASE HAS NOW BEEN OVERTAKEN BY THE CATALOG TWICE. It read 18097 until
  // 2026-11-17 — that is MARION County, Indianapolis, never Monroe — and the mislabel
  // was harmless only while neither was covered. The 2026-11-17 refresh gave 18097 a
  // banner (Essentials keys consolidated Indianapolis/Unigov on the COUNTY fips, not the
  // place fips), so it became a second covered-county shot. It was then moved to 18105,
  // Monroe County IN, which Essentials covered on 2026-12-02 along with all 92 Indiana
  // counties. Both times the case kept rendering and simply stopped testing anything.
  // Hence `expectNoBanner`: the harness now says on screen when this happens, instead of
  // leaving it to someone to re-check. Vinton County is Ohio's least populous and Ohio
  // has no county tier published at all.
  { label: 'County — uncovered, NO IMAGE (brand gradient)', sliceType: 'county', geoid: '39163', name: 'Vinton County', level: 'County', election: null, expectNoBanner: true },
]

/**
 * Reproduces SliceFeedPanel's scroll container EXACTLY: `flex flex-col h-full
 * overflow-y-auto` with the banner as first child and posts below. This is the case
 * that broke — with content below, a flex column shrinks the banner (flex-shrink
 * defaults to 1) even though aspect-ratio gives it a definite height.
 */
function FeedSimulation() {
  const banner = bannerFor('federal', '1807')
  return (
    <section className="mb-8">
      <h3 className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
        FEED SIMULATION — banner + posts in a flex-col scroll container
      </h3>
      <div className="h-[420px] border border-red-400">
        <div className="flex flex-col h-full overflow-y-auto">
          <HeroBanner
            sliceType="federal"
            geoid="US"
            sliceName="United States of America"
            levelLabel="Federal"
            memberCount={6}
            nextElection={NC_GENERAL}
            forecastUrl={null}
            photoUrl={banner ? banner.url : null}
            credit={banner ? banner.credit : null}
          />
          <div className="px-4 py-2 text-sm font-medium text-gray-500">Federal #1</div>
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="m-3 rounded border border-gray-200 p-4 dark:border-gray-700">
              <p className="font-medium text-gray-900 dark:text-gray-100">Poster {i + 1}</p>
              <p className="mt-2 text-gray-700 dark:text-gray-300">
                A post body long enough to give the column something to push against, which is
                the whole point of this case.
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

function Harness() {
  return (
    <div className="mx-auto max-w-6xl bg-white p-4 dark:bg-gray-900">
      <FeedSimulation />
      {CASES.map((c) => {
        const banner = bannerFor(c.sliceType, c.geoid)
        return (
          <section key={c.label} className="mb-8">
            <h3 className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
              {c.label}
              {!banner && ' — bannerFor() returned null'}
            </h3>
            {c.expectNoBanner && banner && (
              <p className="mb-2 rounded bg-red-600 px-2 py-1 text-sm font-semibold text-white">
                This case exists to test the NO-IMAGE fallback, and {c.geoid} now has a
                banner — the catalog grew over it. Move it to an uncovered county geoid,
                or the brand-gradient path is no longer being checked by anything.
              </p>
            )}
            <HeroBanner
              sliceType={c.sliceType}
              geoid={c.geoid}
              sliceName={c.name}
              levelLabel={c.level}
              memberCount={c.members ?? 6}
              population={c.population}
              weather={c.weather}
              isSampleData
              nextElection={c.election}
              forecastUrl={forecastUrlFor(c.sliceType, c.geoid, c.name)}
              photoUrl={banner ? banner.url : null}
              credit={banner ? banner.credit : null}
              photoFocus={banner?.focus ?? null}
            />
          </section>
        )
      })}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>
)
