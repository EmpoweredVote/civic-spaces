#!/usr/bin/env node
/**
 * shoot-welcome.mjs — the four-way visual pass over the signed-out arrival.
 *
 *   npm run dev
 *   npm run shoot:welcome [-- --port 5174] [-- --out welcome-shots]
 *
 * No credential. The two place legs are stubbed from the committed fixtures in
 * `scripts/fixtures/`, exactly as `check-place-entry.mjs` does, so the run is
 * deterministic and offline and every cell is the same place every time.
 *
 * ── 🔴 A CLEAN RUN ONLY PROVES THE PNGs DECODED ──────────────────────────────
 *
 * `16-VALIDATION.md` says so and Phase 16 found it to be true more than once: a
 * script that exits 0 having written 24 images has verified that 24 images are
 * writable. **LOOK AT THEM.** This script's only job is to put the right pixels
 * in front of a human and to print, beside each cell, what was actually on
 * screen — because a screenshot cannot tell "absent" from "scrolled out of
 * view", and three of the questions worth asking are measurements rather than
 * impressions:
 *
 *   · is the primary action above the fold at 390x844?
 *   · does anything overflow horizontally?
 *   · did the page render the thing this cell is named after at all?
 *
 * All three are printed per cell. The judgement is still the human's.
 *
 * ── The matrix ───────────────────────────────────────────────────────────────
 *
 * Six presentations x two themes x two viewports = 24 cells.
 *
 *   1 welcome      the welcome screen, signed out, nothing chosen
 *   2 results      the picker open with results
 *   3 no-results   the picker with NO results — the honest line
 *   4 explore      a visited place, Explore, signed out
 *   5 conversations a visited place, Conversations — the honest unavailable state
 *   6 member       a visited place, signed in (?dev=1), place strip and sidebar
 *
 * Per cell, two kinds of image, which is `shoot-explore.mjs`'s convention and is
 * kept because the two answer different questions:
 *
 *   {cell}-full.png    the whole document in one strip. Answers "does this read
 *                      as one screen, or as a wall?" Too tall to read small print.
 *   {cell}-f1..fN.png  viewport frames walking down the page. The only ones small
 *                      print is legible in, and the ones the copy is read from.
 *
 * ── 🔴 The theme is ASSERTED, never assumed ──────────────────────────────────
 *
 * Playwright's `colorScheme` context option does NOTHING in this app. The
 * bootstrap in `index.html` reads the `ev_theme` cookie before first
 * paint and deliberately ignores `prefers-color-scheme` — it tests
 * `s !== 'light'`, not `s === 'dark'`. A run that does not assert this silently
 * produces 24 dark images and reports a four-way pass, which is worse than no
 * run because it looks like coverage.
 *
 * So the cookie is set on the CONTEXT, `documentElement.classList` is checked
 * against it before every single shot, a mismatch is a hard stop, and the
 * ASSERTED theme is in the filename — `1-welcome-light-390-f1.png` — so a
 * mislabelled image is visible in a directory listing rather than only in a
 * viewer.
 *
 * ── Playwright, the repo's way ───────────────────────────────────────────────
 *
 * 🔴 It is a GLOBAL install here, not a dependency — `node_modules` is the wrong
 * place to look. `loadChromium` below is copied from `check-explore-gate.mjs`
 * rather than re-derived, including the `mod.chromium ?? mod.default?.chromium`
 * read: the global package's export shape differs between its CJS and ESM entry
 * points.
 *
 */
import { mkdirSync, existsSync, readdirSync, unlinkSync } from 'node:fs'

const arg = (flag, fallback) => {
  const i = process.argv.indexOf(flag)
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback
}

const PORT = arg('--port', '5173')
const OUT = arg('--out', 'welcome-shots')
const ORIGIN = `http://localhost:${PORT}`
/**
 * `--audit` adds the contrast, hit-test and reduced-motion pass to the same run.
 * `--audit-only` skips the 24 cells, which is the flag to use while iterating on
 * a colour: the images take about three minutes and the audit about one.
 */
const WANT_AUDIT = process.argv.includes('--audit') || process.argv.includes('--audit-only')
const WANT_SHOTS = !process.argv.includes('--audit-only')

// ── Selectors, shared with check-place-entry.mjs ─────────────────────────────

const WELCOME = '[data-welcome-screen]'
const PICKER = '[data-place-picker]'
const HERO_PICKER = '[data-place-picker="hero"]'
const COMPACT_PICKER = '[data-place-picker="compact"]'
const PROBLEM = '[data-place-picker-problem]'
const STRIP = '[data-place-strip]'
const LEAVE = '[data-place-strip-leave]'
/** 🔴 The place-change control, and the thing to WAIT on for a signed-in
 *  member — never `STRIP`. See the comment in `walkMember`. There are two of
 *  these in the tree and exactly one is visible per breakpoint, so every use
 *  is `:visible`-filtered. */
const CHANGE = '[data-place-change]'
const PANEL = '#forum-view-explore'
const FEED_PANEL = '#forum-view-conversations'

/** The place every cell lands on, and the query the no-results fixture answers. */
const PLACE_QUERY = 'asheville'
const NO_MATCH = 'zzzqqqxnotaplace'

/**
 * The two geoids the member walk's rosters belong to. MEASURED, by logging the
 * by-area POST bodies through a pass-through route, not read off a map: the
 * whole walk makes exactly TWO requests — `1805860` at boot and `3702140` when
 * the place changes. Federal and the return home are served from React Query's
 * cache and the widget's tab filter with no second call, so these two responses
 * decide all FOUR roster positions.
 */
const HOME_GEOID = '1805860' // Bloomington, IN — the dev id's own place
const VISITED_GEOID = '3702140' // Asheville, NC — what PLACE_QUERY resolves to

const DESKTOP = { width: 1440, height: 1000 }
const MOBILE = { width: 390, height: 844 }
const VIEWPORTS = [DESKTOP, MOBILE]
const THEMES = ['light', 'dark']

/**
 * Console noise the dev fixtures produce by design. `CLAUDE.md` records that
 * member-only APIs 401 for the dev id and that the accounts session endpoint
 * sends no CORS header for localhost. Suppressed lines are COUNTED and the
 * first of each is PRINTED, so this allowlist cannot quietly become a place a
 * real error hides.
 */
const EXPECTED_NOISE = [/Failed to load resource/, /blocked by CORS policy/, /net::ERR_/]

/**
 * Playwright is not a dependency of this repo — it is a GLOBAL install, so
 * node_modules is the wrong place to look. Resolve a local devDependency first,
 * then the global root. The global package is CommonJS, so the namespace exposes
 * chromium under `default`: read both, or this silently yields undefined.
 */
async function loadChromium() {
  const specs = ['playwright']
  try {
    const { execFileSync } = await import('node:child_process')
    const { pathToFileURL } = await import('node:url')
    const { join } = await import('node:path')
    const root = execFileSync('npm', ['root', '-g'], { encoding: 'utf8', shell: true }).trim()
    if (root) specs.push(pathToFileURL(join(root, 'playwright', 'index.js')).href)
  } catch { /* no global npm root; local-only is fine */ }

  for (const spec of specs) {
    try {
      const mod = await import(spec)
      const c = mod.chromium ?? mod.default?.chromium
      if (c) return c
    } catch { /* try the next location */ }
  }
  return null
}

// ── Fixtures and the stubs that serve them ───────────────────────────────────

async function readFixtures() {
  const { readFile } = await import('node:fs/promises')
  const { fileURLToPath } = await import('node:url')
  const { dirname, join } = await import('node:path')
  const here = dirname(fileURLToPath(import.meta.url))
  const load = async (name) => JSON.parse(await readFile(join(here, 'fixtures', name), 'utf8'))
  return {
    asheville: (await load('place-search-asheville.json')).rows,
    none: (await load('place-search-no-results.json')).rows,
    coordinates: (await load('coordinate-lookup-asheville.json')).body,
  }
}

/**
 * Only the two RESOLUTION legs are stubbed here. Banners, meetings, elections,
 * compass topics and the by-area officials reach the network exactly as they do
 * for a real visitor — they are what these images are of, and faking them would
 * be shooting the fixtures rather than the page.
 *
 * 🔴 The AUDIT is the other case, and takes `stubOfficials` on top. A
 * measurement is not a photograph. With `/api` pointed at a dead port the audit
 * read 356 PASS / 4 FAIL — the two VISITING roster positions in both desktop
 * cells — while the two own-spaces positions stayed green on the dev id's
 * fixture fallback. Those four reds are a true statement about ev-accounts and
 * a useless one about the branch under test, which is the same reason
 * `check:place-resolve` runs WITHOUT `--live` in CI.
 */
async function stubPlaceLegs(page, fx) {
  await page.route('**/api/essentials/location-search*', (route) => {
    const q = (new URL(route.request().url()).searchParams.get('q') ?? '').toLowerCase()
    const rows = q.includes(NO_MATCH) ? fx.none : fx.asheville
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) })
  })
  await page.route('**/api/essentials/coordinate-lookup', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fx.coordinates) }),
  )
}

/**
 * A roster whose NAMES CARRY THE GEOID, copied from `check-explore-gate.mjs`
 * rather than re-derived — including the `GEOID-<id>` prefix, so the two
 * scripts stay readable against each other.
 *
 * 🔴 The tag is the whole reason this stub is safe to add. A stub that answered
 * with plausible officials would turn "the roster renders" into a check that
 * CANNOT FAIL — the stub always answers, so the widget always fills — and would
 * quietly retire the only thing the printed read was ever for: that the roster
 * FOLLOWS THE PLACE. Tagged, the script can tell Asheville's roster from
 * Bloomington's, which is precisely what "no script can tell one real person's
 * name from another's" said it could not do. The note was right about names and
 * wrong about identity, the same shape as the three #176 corrected.
 *
 * Three district types, because the widget filters by tab: the City tab reads
 * LOCAL and the Federal tab NATIONAL_LOWER off the SAME response.
 */
function taggedRoster(geoId) {
  const one = (district_type, office_title) => ({
    id: `${geoId}-${district_type}`,
    full_name: `GEOID-${geoId} ${office_title}`,
    office_title,
    photo_origin_url: '',
    district_type,
    government_type: 'CHECK_FIXTURE',
    is_vacant: false,
    is_elected: true,
    images: [],
  })
  return [one('LOCAL', 'Mayor'), one('COUNTY', 'County Commissioner'), one('NATIONAL_LOWER', 'U.S. Representative')]
}

/**
 * 🔴 by-area is a POST and the geoid is in the BODY, not the query string — a
 * stub keyed on the URL would serve every place the same roster and the
 * identity assertions below would pass on a walk that never changed place.
 * That mistake is recorded in 17-VALIDATION against `check-place-entry`.
 */
async function stubOfficials(page) {
  await page.route('**/api/essentials/browse/by-area', (route) => {
    let geoId = 'UNKNOWN'
    try {
      geoId = JSON.parse(route.request().postData() ?? '').geo_id ?? 'UNKNOWN'
    } catch {
      /* an unparseable body should reach the assertion as UNKNOWN, not as a throw */
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(taggedRoster(geoId)),
    })
  })
}

// ── Page-side readers (one serialisable argument each) ───────────────────────

/**
 * What a cell is allowed to claim about itself, measured rather than assumed.
 *
 * `aboveFold` is the question the plan asks by name: on a 390x844 phone, is the
 * welcome screen's PRIMARY action — the picker input — on screen without a
 * scroll? Reported as the input's own rect against `innerHeight`, so a reader
 * can see how much margin there is rather than a bare yes.
 */
function readCell({ picker, panel, feed, strip, welcome }) {
  const vis = (el) => !!el && el.offsetParent !== null
  const doc = document.documentElement
  const input = document.querySelector(`${picker} input[role="combobox"]`)
  const rect = input ? input.getBoundingClientRect() : null
  const p = document.querySelector(panel)
  const f = document.querySelector(feed)
  return {
    docHeight: Math.max(doc.scrollHeight, document.body.scrollHeight),
    innerHeight: window.innerHeight,
    // A horizontal scrollbar at 390 is the second question the plan asks.
    overflowX: doc.scrollWidth - doc.clientWidth,
    dark: doc.classList.contains('dark'),
    welcome: !!document.querySelector(welcome),
    pickerInput: !!input,
    pickerTop: rect ? Math.round(rect.top) : null,
    pickerBottom: rect ? Math.round(rect.bottom) : null,
    aboveFold: rect ? rect.bottom <= window.innerHeight && rect.top >= 0 : null,
    options: document.querySelectorAll(`${picker} [role="option"]`).length,
    problem: (document.querySelector('[data-place-picker-problem]')?.innerText || '').trim(),
    strip: document.querySelector(strip)?.getAttribute('data-place-strip') ?? null,
    stripText: (document.querySelector(strip)?.innerText || '').replace(/\s+/g, ' ').trim(),
    hero: document.querySelector('h2')?.innerText?.replace(/\s+/g, ' ').trim() ?? null,
    explore: vis(p) ? [...p.querySelectorAll('[data-explore-module]')].map((d) => d.dataset.exploreModule) : null,
    conversations: vis(f) ? (f.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 180) : null,
    notice: document.querySelector('[data-read-only-notice]')?.getAttribute('data-read-only-notice') ?? null,
    // The sidebar is `hidden` below md and collapsible above it; reported, never
    // assumed, and read by its widget's own title rather than by a marker that
    // would have to be added to a component for a screenshot's benefit.
    sidebar: /Representing This Community/i.test(document.body.innerText || ''),
    textLen: (document.body.innerText || '').length,
  }
}

// ── Harness ──────────────────────────────────────────────────────────────────

const chromium = await loadChromium()
if (!chromium) {
  console.error('Playwright not found locally or globally. It is a GLOBAL install here —')
  console.error('node_modules is the wrong place to look. See CLAUDE.md.')
  process.exit(1)
}

if (WANT_SHOTS) {
  if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true })
  for (const f of readdirSync(OUT)) if (f.endsWith('.png')) unlinkSync(`${OUT}/${f}`)
}

const fx = await readFixtures()
const browser = await chromium.launch()

const written = []
const cells = []
const notes = []
const errors = { page: [], console: [], noise: [] }

function attachErrorSinks(page) {
  page.on('pageerror', (e) => errors.page.push(String(e)))
  page.on('console', (m) => {
    if (m.type() !== 'error') return
    const t = m.text()
    ;(EXPECTED_NOISE.some((re) => re.test(t)) ? errors.noise : errors.console).push(t)
  })
}

/**
 * `window.__csVisible(node)` — the ONE answer to "can a sighted reader see
 * this?", installed into every page before any of its own script runs.
 *
 * 🔴 It lives here, and not inside a probe, because there are two probes.
 * `auditProbe` measures contrast and `auditHit` hit-tests controls, each is
 * serialised into the page separately, and for a while only one of them
 * filtered its matches at all — so a selector could resolve to a hidden
 * element in one and the live one in the other, and both printed PASS. One
 * definition, one place, both callers.
 *
 * Visible is deliberately NOT `offsetParent === null`: that is null for a
 * `position: fixed` element and `undefined` for an `<svg>`, so the old test
 * called a fixed element hidden and an invisible icon visible. A bounding box
 * is true for both.
 *
 * 🔴 But a bounding box is necessary and NOT sufficient. `sr-only` is a REAL
 * box. Measured in this build's own CSS, Tailwind v4 emits:
 *
 *     .sr-only{clip-path:inset(50%);white-space:nowrap;border-width:0;
 *              width:1px;height:1px;margin:-1px;padding:0;
 *              position:absolute;overflow:hidden}
 *
 * — 1×1 and clipped to nothing, so `width > 0 && height > 0` is **true** for
 * it. The welcome screen passes `hideHelp`, which puts the picker's help line
 * in exactly that state, and the contrast probe measured it anyway and printed
 * `7.56:1 … PASS` four times a run. A ratio for text nobody can see is not a
 * finding in either direction; it is an assertion about nothing.
 *
 * Four ways to be unreadable, and the walk up the tree is the point of three
 * of them — `sr-only` is as often on a WRAPPER as on the text, and a child of
 * a clipped 1×1 box still reports its own full-size layout rect:
 *
 *   1. no box at all — covers `display: none` and a detached node
 *   2. `visibility: hidden|collapse` — inherited, so the element's own
 *      computed value already answers for its ancestors
 *   3. clipped away — `clip-path: inset(50%)` (v4) or the older
 *      `clip: rect(0px, 0px, 0px, 0px)`, both of which still mean "nothing"
 *   4. a hairline box that hides its overflow, which is the generic `sr-only`
 *      recipe with or without the clip, plus `opacity: 0`, which does NOT
 *      inherit and so has to be asked of every ancestor
 */
function installVisible() {
  const clippedToNothing = (cs) =>
    /inset\(\s*50%/.test(cs.clipPath || '') ||
    /rect\(\s*0px,?\s*0px,?\s*0px,?\s*0px\s*\)/.test(cs.clip || '')

  window.__csVisible = (n) => {
    const r = n.getBoundingClientRect()
    if (r.width <= 0 || r.height <= 0) return false
    const own = getComputedStyle(n)
    if (own.visibility === 'hidden' || own.visibility === 'collapse') return false
    for (let a = n; a; a = a.parentElement) {
      const cs = a === n ? own : getComputedStyle(a)
      if (parseFloat(cs.opacity) === 0) return false
      if (clippedToNothing(cs)) return false
      // A 1px box only hides what is inside it when it clips. `overflow` is
      // `visible` on ordinary layout boxes, so this does not catch thin rules.
      const box = a === n ? r : a.getBoundingClientRect()
      if (cs.overflow !== 'visible' && (box.width <= 2 || box.height <= 2)) return false
    }
    return true
  }
}

async function freshContext(theme, viewport, { reducedMotion } = {}) {
  const ctx = await browser.newContext({
    viewport,
    deviceScaleFactor: 2,
    ...(reducedMotion ? { reducedMotion: 'reduce' } : {}),
  })
  // Before any page script: both probes assume it is already there.
  await ctx.addInitScript(installVisible)
  await ctx.addCookies([{ name: 'ev_theme', value: theme, domain: 'localhost', path: '/' }])
  const page = await ctx.newPage()
  attachErrorSinks(page)
  await stubPlaceLegs(page, fx)
  return { ctx, page }
}

/**
 * 🔴 Asserted, never assumed, and a hard stop on mismatch.
 *
 * The cookie is the only thing that decides the theme (see the header), so the
 * class on <html> is the only evidence the cell is the theme it is named after.
 * Every shot goes through this.
 */
async function assertTheme(page, theme, where) {
  const dark = await page.evaluate(() => document.documentElement.classList.contains('dark'))
  if (dark !== (theme === 'dark')) {
    throw new Error(
      `theme ${theme} did not apply at ${where} — documentElement.dark=${dark}. ` +
        'The ev_theme cookie is the switch; Playwright colorScheme does nothing here.',
    )
  }
}

/**
 * One cell: the whole document as one strip, then viewport frames down it.
 *
 * The theme is asserted immediately before the first pixel is written, not at
 * page load — a cell that drifted mid-walk would otherwise be labelled by the
 * theme it started in.
 */
async function shootCell(page, cell, theme, vp) {
  await assertTheme(page, theme, cell)
  await page.evaluate(() => window.scrollTo(0, 0))
  await untilSettled(page, scrollSig, null, 3000)

  const seen = await page.evaluate(readCell, {
    picker: PICKER, panel: PANEL, feed: FEED_PANEL, strip: STRIP, welcome: WELCOME,
  })

  if (WANT_SHOTS) {
    await page.screenshot({ path: `${OUT}/${cell}-full.png`, fullPage: true })
    written.push(`${cell}-full.png`)
    const frames = Math.min(12, Math.max(1, Math.ceil(seen.docHeight / vp.height)))
    for (let i = 0; i < frames; i += 1) {
      await page.evaluate((y) => window.scrollTo(0, y), i * vp.height)
      await untilSettled(page, scrollSig, null, 2000)
      await page.screenshot({ path: `${OUT}/${cell}-f${i + 1}.png` })
      written.push(`${cell}-f${i + 1}.png`)
    }
    await page.evaluate(() => window.scrollTo(0, 0))
    await untilSettled(page, scrollSig, null, 2000)
    seen.frames = frames
  }

  cells.push({ cell, seen })
  return seen
}

function reportCell(cell, seen) {
  const bits = [
    `dark=${seen.dark}`,
    `doc=${seen.docHeight}px`,
    `overflowX=${seen.overflowX}`,
  ]
  if (seen.pickerInput) bits.push(`picker ${seen.pickerTop}→${seen.pickerBottom} aboveFold=${seen.aboveFold}`)
  if (seen.options) bits.push(`options=${seen.options}`)
  if (seen.strip) bits.push(`strip=${seen.strip}`)
  if (seen.notice) bits.push(`notice=${seen.notice}`)
  console.log(`  ${cell}`)
  console.log(`      ${bits.join('  ·  ')}`)
  if (seen.hero) console.log(`      h2        "${seen.hero.slice(0, 90)}"`)
  if (seen.problem) console.log(`      problem   "${seen.problem}"`)
  if (seen.stripText) console.log(`      strip     "${seen.stripText.slice(0, 110)}"`)
  if (seen.explore) console.log(`      explore   [${seen.explore.join(', ')}]`)
  if (seen.conversations) console.log(`      convos    "${seen.conversations.slice(0, 110)}"`)
  if (seen.overflowX > 0) notes.push(`🔴 ${cell}: horizontal overflow of ${seen.overflowX}px`)
  if (seen.pickerInput && seen.aboveFold === false) {
    notes.push(`🔴 ${cell}: the picker input is NOT above the fold (top ${seen.pickerTop}, viewport ${seen.innerHeight})`)
  }
}

// ── The walks ────────────────────────────────────────────────────────────────

/**
 * ── Waiting for the condition, not for a guess at how long it takes ─────────
 *
 * 🔴 These replaced 30 fixed `waitForTimeout` calls — 40.9s of literal sleeping
 * in the source, and about 103s of a 186s run once the four cells are counted.
 * A fixed sleep is wrong in both directions at once: too long on this machine
 * (the run is mostly idle) and too short on a loaded CI runner, where it fails
 * as a product bug rather than as a slow page. Every one of them was followed
 * by a read of some condition, which is the condition to wait for.
 *
 * 🔴 `until` and `untilSettled` DO NOT THROW on timeout, and that is the whole
 * safety argument for this change. Each call site used to sleep and then
 * assert; it now waits for the condition and then makes the SAME assertion. If
 * the condition never arrives we have waited the cap and the assertion reports
 * it, with its own message, exactly as a too-short sleep would have. Throwing
 * here would convert soft, well-described failures into an aborted walk.
 *
 * The caps are therefore budgets, not expectations: they are what the run
 * spends when something is broken, and they should never be reached otherwise.
 */
const POLL_MS = 40

/** Poll `probe` in the page until it returns true, or `cap` ms pass. */
async function until(page, probe, arg, cap) {
  const deadline = Date.now() + cap
  for (;;) {
    let ok = false
    // An `evaluate` that lands mid-navigation rejects. That is a "not yet",
    // not a failure, and a run must not die of one.
    try { ok = await page.evaluate(probe, arg) } catch { ok = false }
    if (ok === true) return true
    if (Date.now() >= deadline) return false
    await page.waitForTimeout(POLL_MS)
  }
}

/**
 * Poll a SIGNATURE and return once it reads the same twice in a row.
 *
 * `probe` returns a string once the page is ready, or `null` while it is not.
 * Two equal readings is what separates "finished" from "still growing": a page
 * whose fonts are still swapping or whose list is still filling reports a
 * different height or child count each time, and a single truthy reading would
 * accept it mid-flight. That is the failure a sleep was hiding.
 */
async function untilSettled(page, probe, arg, cap) {
  const deadline = Date.now() + cap
  let last = null
  for (;;) {
    let now = null
    try { now = await page.evaluate(probe, arg) } catch { now = null }
    if (now !== null && now === last) return true
    last = now
    if (Date.now() >= deadline) return false
    await page.waitForTimeout(POLL_MS)
  }
}

/**
 * The welcome screen is mounted, laid out, and using its REAL fonts.
 *
 * 🔴 `document.fonts.ready` is not decoration here. Half this script measures
 * contrast and element rects; a probe that runs while the fallback font is
 * still in place measures a box that is about to change size. The old 2200ms
 * sleep was buying this and not saying so.
 */
const welcomeSig = async () => {
  if (document.readyState !== 'complete') return null
  await document.fonts.ready
  const w = document.querySelector('[data-welcome-screen]')
  if (!w) return null
  if (!w.querySelector('input[role="combobox"]')) return null
  const cards = w.querySelectorAll('button[aria-haspopup="dialog"]').length
  if (cards === 0) return null
  return `${Math.round(document.documentElement.scrollHeight)}|${cards}`
}

/** The shell is up, the named panel is the visible one, and it has stopped moving. */
const panelSig = async (sel) => {
  if (document.readyState !== 'complete') return null
  await document.fonts.ready
  const el = document.querySelector(sel)
  if (!el || el.offsetParent === null) return null
  return `${Math.round(document.documentElement.scrollHeight)}|${Math.round(el.getBoundingClientRect().height)}`
}

/**
 * Nothing in particular — the page simply stopped changing.
 *
 * For the two moves whose own completion has no attribute to read: height plus
 * element count moves while React re-renders and is still when it is done.
 */
const quietSig = async () => {
  if (document.readyState !== 'complete') return null
  await document.fonts.ready
  return `${Math.round(document.documentElement.scrollHeight)}|${document.querySelectorAll('*').length}`
}

/** Scroll position and document height together, for a cell about to be read. */
const scrollSig = () =>
  `${Math.round(window.scrollY)}|${Math.round(document.documentElement.scrollHeight)}`

/** An open dialog's rect, so an entrance animation is waited out rather than slept through. */
const dialogSig = () => {
  const d = document.querySelector('dialog[open]')
  if (!d) return null
  const r = d.getBoundingClientRect()
  if (r.width === 0 || r.height === 0) return null
  return `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)},${Math.round(r.height)}`
}

/** No dialog is open. The condition the four dismissal assertions each read next. */
const noneOpen = () => document.querySelectorAll('dialog[open]').length === 0

/** A picker's input is on screen and can be typed into. */
const pickerReady = (scope) => {
  const el = document.querySelector(`${scope} input[role="combobox"]`)
  return !!el && el.offsetParent !== null
}

/** What a picker's list currently holds, plus whether the honest line is up. */
const pickerState = (scope) => {
  const root = document.querySelector(scope)
  const opts = root ? [...root.querySelectorAll('[role="option"]')] : []
  return {
    count: opts.length,
    sig: opts.map((o) => (o.textContent || '').replace(/\s+/g, ' ').trim()).join('|'),
    problem: !!document.querySelector('[data-place-picker-problem]'),
  }
}

/** Type into a picker, from empty, and wait for the list (or the honest line). */
async function typeInto(page, scope, text, { expectOptions = true } = {}) {
  const input = page.locator(`${scope} input[role="combobox"]`)
  await input.click()
  await input.fill('')
  // 🔴 What the list held BEFORE this query. `usePlaceSearch` debounces at
  // 250ms and the stub answers every query, so a run that waited only for
  // `[role="option"]` would be satisfied by the PREVIOUS query's list and read
  // the wrong one. The old guard was a 900ms sleep, which is that hazard
  // restated as a hope; this waits for the list to actually CHANGE, which is
  // what the sleep was approximating.
  const before = await page.evaluate(pickerState, scope)
  await input.fill(text)

  // The one justified floor in this file, and it is a known interval rather
  // than a guess: nothing the debounce produces can arrive before 250ms, so a
  // list seen sooner is necessarily the old one. 300 rounds it up.
  const floor = Date.now() + 300
  const deadline = Date.now() + 15000
  for (;;) {
    const now = await page.evaluate(pickerState, scope)
    const arrived = expectOptions
      ? now.count > 0 && now.sig !== before.sig
      : now.count === 0 && now.problem
    if (Date.now() >= floor && arrived) return
    if (Date.now() >= deadline) {
      throw new Error(
        `${scope}: typed "${text}" and ` +
          (expectOptions
            ? `no NEW list arrived within 15s (${now.count} option(s), unchanged from before the keystroke)`
            : `the honest no-results line never replaced the list within 15s (${now.count} option(s) still up)`),
      )
    }
    await page.waitForTimeout(POLL_MS)
  }
}

/** Wait until the shell replaced the welcome screen. Never a bare selector wait. */
async function settle(page, timeout = 25000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    const state = await page.evaluate(
      ({ p, w }) => {
        const panel = document.querySelector(p)
        if (panel && panel.offsetParent !== null) return 'shell'
        if (document.querySelector(w)) return 'welcome'
        return 'neither'
      },
      { p: PANEL, w: WELCOME },
    )
    if (state === 'shell') return 'shell'
    // A poll interval, not a settle — this loop was already condition-based.
    // 400ms just meant up to 400ms of waiting after the shell was already up.
    await page.waitForTimeout(POLL_MS * 3)
  }
  return 'stuck'
}

async function goToView(page, view) {
  await page.getByRole('tab', { name: view === 'explore' ? /Explore/i : /Conversations/i }).click()
  // Every feed panel is mounted at once and the inactive ones are hidden with
  // CSS (CLAUDE.md, "Every feed panel is mounted at once"), so "the tab
  // switched" is exactly "this panel became the visible one, and then stopped
  // resizing".
  await untilSettled(page, panelSig, view === 'explore' ? PANEL : FEED_PANEL, 10000)
}

/**
 * Presentations 1-5, signed out, in ONE page load.
 *
 * `?signedout=1` is 17-01's dev-only, session-scoped visitor switch — it is
 * checked FIRST, before the hash, localStorage and silent-SSO paths, because it
 * only ever REMOVES a session and so can confer no privilege. On a fresh clone
 * it is the only way to reach this screen at all: with no VITE_SUPABASE_URL,
 * `useAuth` enters dev-guest mode unconditionally, so dropping `?dev=1` does
 * NOT sign you out.
 */
async function walkSignedOut(theme, vp, tag) {
  const { ctx, page } = await freshContext(theme, vp)
  await page.goto(`${ORIGIN}/?signedout=1`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector(WELCOME, { timeout: 25000 })
  await untilSettled(page, welcomeSig, null, 10000)
  await assertTheme(page, theme, `${tag} (boot)`)

  // 1 — nothing chosen
  reportCell(`1-welcome-${tag}`, await shootCell(page, `1-welcome-${tag}`, theme, vp))

  // 2 — the picker open, with results
  await typeInto(page, HERO_PICKER, PLACE_QUERY)
  reportCell(`2-results-${tag}`, await shootCell(page, `2-results-${tag}`, theme, vp))

  // 3 — the picker with NO results: the honest line, not a blank list
  await typeInto(page, HERO_PICKER, NO_MATCH, { expectOptions: false })
  await page.waitForSelector(PROBLEM, { timeout: 15000 })
  reportCell(`3-no-results-${tag}`, await shootCell(page, `3-no-results-${tag}`, theme, vp))

  // 4 — a real place, Explore
  await typeInto(page, HERO_PICKER, PLACE_QUERY)
  await page.locator(`${HERO_PICKER} [role="option"]`).first().click()
  const state = await settle(page)
  if (state !== 'shell') throw new Error(`${tag}: the place never resolved — settled on "${state}"`)
  await untilSettled(page, panelSig, PANEL, 10000)
  await goToView(page, 'explore')
  reportCell(`4-explore-${tag}`, await shootCell(page, `4-explore-${tag}`, theme, vp))

  // 5 — the same place, Conversations: the honest unavailable state
  await goToView(page, 'conversations')
  reportCell(`5-conversations-${tag}`, await shootCell(page, `5-conversations-${tag}`, theme, vp))

  await ctx.close()
}

/**
 * Presentation 6 — a signed-in member visiting ANOTHER place, with the place
 * strip and the sidebar. `cs_active_tab` is planted before first paint because
 * the app otherwise lands on `federal`, and City is where the sidebar's
 * officials and the strip are both worth looking at.
 *
 * 🔴 `&place=bloomington`, NOT a bare `?dev=1`, and the reason is a finding this
 * run made rather than a preference.
 *
 * The bare dev guest lives in **Asheville** — which is also the place every cell
 * in this script resolves. So the first draft of presentation 6 was a member
 * entering THEIR OWN CITY, and the notice it shot read `sibling-shard`:
 * *"You're exploring Slice — read-only"*, with an em-dash where the shard number
 * should be, because `placeSlices()` hands `whyNoWrite` a `place:` sentinel id
 * that is not in `ownedSliceIds` while `placeKey('city','3702140')` IS in
 * `ownedPlaceKeys` — branch 4. `check:explore-gate`'s `member-other-place`
 * viewer never sees it because that viewer boots on `&place=bloomington` and so
 * is genuinely somewhere else. Logged as item 4 of this phase's
 * `deferred-items.md`; this cell is about a member at a place that is NOT
 * theirs, which is the state the phase is for, so it boots in Bloomington.
 */
async function walkMember(theme, vp, tag) {
  const { ctx, page } = await freshContext(theme, vp)
  await page.addInitScript(() => {
    try { localStorage.setItem('cs_active_tab', 'city') } catch { /* blocked storage is item 1 */ }
  })
  await page.goto(`${ORIGIN}/?dev=1&place=bloomington`, { waitUntil: 'domcontentloaded' })
  // 🔴 Wait for the CONTROL, not the strip container. Waiting on the container
  // hung every run of this script at cell 6 of 24, so presentations 6 and the
  // ENTIRE audit pass never ran, in any theme or viewport — a tool that looked
  // like it was failing on the branch under test when it fails on main too.
  //
  // A member booting on their OWN place renders `data-place-strip="own"`, whose
  // only child is `md:hidden`. At 1440 that is a zero-height box, which
  // Playwright correctly reports as hidden. The capability is NOT missing:
  // measured on this tree, there are two `[data-place-change]` controls and
  // exactly one is visible per breakpoint — at 1440 the one OUTSIDE the strip
  // is 45x17 while the strip's is 0x0, at 390 they swap, and clicking the
  // visible one opens the picker at both. That is why `check:place-entry` is
  // green on the same commit: it waits on `[data-place-change]:visible`, which
  // is what actually proves a member can reach `enterPlace`. Match it.
  await page.waitForSelector(`${CHANGE}:visible`, { timeout: 25000 })
  await untilSettled(page, quietSig, null, 12000)
  await assertTheme(page, theme, `${tag} (boot)`)

  // The strip's own entry point — D-19's second one, the SAME PlacePicker.
  await page.locator(`[data-place-change]:visible`).first().click()
  await until(page, pickerReady, COMPACT_PICKER, 10000)
  await typeInto(page, COMPACT_PICKER, PLACE_QUERY)
  await page.locator(`${COMPACT_PICKER} [role="option"]`).first().click()
  // The next line reads the strip's own attribute, so wait for that attribute.
  // On timeout we fall through and the throw below reports what it actually
  // says, which is a better message than this wait could produce.
  await until(page, (s) => document.querySelector(s)?.getAttribute('data-place-strip') === 'visiting', STRIP, 15000)
  const visiting = await page.evaluate((s) => document.querySelector(s)?.getAttribute('data-place-strip'), STRIP)
  if (visiting !== 'visiting') throw new Error(`${tag}: the member never entered the place (strip="${visiting}")`)
  await goToView(page, 'explore')
  const seen = await shootCell(page, `6-member-${tag}`, theme, vp)
  reportCell(`6-member-${tag}`, seen)
  // 🔴 Named, not assumed. If this cell ever shoots `sibling-shard` again it is
  // the self-visit above, and the image would look plausible while showing the
  // wrong state entirely.
  if (seen.notice !== 'other-place') {
    notes.push(`🔴 6-member-${tag}: the notice reads "${seen.notice}", not "other-place" — see the comment on walkMember`)
  }
  if (!seen.sidebar && vp.width >= 768) {
    notes.push(`🔴 6-member-${tag}: no "Representing This Community" widget — the sidebar this cell exists to show is absent`)
  }

  await ctx.close()
}

// ═════════════════════════════════════════════════════════════════════════════
// AUDIT — contrast through a canvas, hit-tests at both viewports, reduced motion
// ═════════════════════════════════════════════════════════════════════════════

const RAIL_SEL = 'nav[aria-label="Civic space navigation"]'
const TABBAR_SEL = 'nav[aria-label="Slice tabs"]'
const rosters = []

let auditPass = 0
let auditFail = 0
const auditSkips = []

function aCheck(label, ok, detail) {
  if (ok) {
    auditPass += 1
    console.log(`  PASS  ${label}`)
  } else {
    auditFail += 1
    console.log(`  FAIL  ${label}${detail === undefined ? '' : `\n            ${detail}`}`)
    notes.push(`🔴 audit: ${label}`)
  }
}

function aSkip(label, why) {
  auditSkips.push(`${label} — ${why}`)
  console.log(`  SKIP  ${label}\n            ${why}`)
}

/**
 * The one place an `auditHit` result turns into words, so all five call sites
 * say the same thing.
 *
 * 🔴 It prints `why` when there is one. The call sites used to hard-code
 * "elementFromPoint landed on ${blockedBy}", which is the wrong sentence for
 * the two results that never get as far as a hit-test — a zero-size box and an
 * off-screen control both reported `landed on undefined`, a FAIL whose detail
 * line described a measurement that did not happen.
 *
 * `visible > 1` is reported rather than judged: several live matches is the
 * intent for `[role="option"]` and a flaw in a selector meant to name one
 * control, and this function cannot tell which it is looking at.
 */
function hitDetail(h) {
  const where = h.why ?? `elementFromPoint landed on ${h.blockedBy}`
  return `${where} · ${h.visible} of ${h.matched} matches visible`
}

/**
 * 🔴 In the LABEL, not the detail, because `aCheck` prints a detail only on
 * FAIL — so anything that belongs on a PASS has to go here or it is written
 * for nobody. A selector that names one control and finds several live ones is
 * exactly the sort of thing a green run should still say out loud:
 * `[data-welcome-screen] a[href]` resolves to three anchors, TWO of them
 * visible, because the EV photo credit is a link too. The sign-in link happens
 * to be first today. Nothing enforces that, and when it changes the label will
 * name the credit link and the check will still be green.
 */
function hitWhich(h) {
  if (!(h.visible > 1)) return ''
  return ` · 1 of ${h.visible} visible: "${h.text}"`
}

/** A selector that matched only hidden nodes is a different fact from one that matched nothing. */
function hitSkip(h) {
  return h.matched
    ? `no VISIBLE element matched — ${h.matched} hidden match${h.matched === 1 ? '' : 'es'} in the DOM`
    : 'not in the DOM'
}

/**
 * 🔴 A GROUP THAT CANNOT RUN MUST FAIL, NOT CRASH.
 *
 * 17-06 paid for this one: hiding the control `readNotOverGated` exists to
 * catch made every locator in it time out, and the unguarded throw killed the
 * whole process — no FAIL line, no summary, no sign of which viewer had got
 * that far. 17-VALIDATION.md records it as a finding in its own right.
 *
 * This audit reproduced it exactly. The hit-test revert — `pointer-events-none`
 * on the picker input, which is the PR #92 failure in miniature — made
 * `typeInto`'s click time out, and the run died with a Playwright stack trace
 * BEFORE the hit-test assertion the revert was aimed at. A crashed run tells
 * you less than a failed one.
 */
async function guarded(label, fn) {
  try {
    await fn()
  } catch (e) {
    aCheck(label, false, `the group could not run: ${String(e).split('\n')[0].slice(0, 180)}`)
  }
}

/**
 * 🔴 THE CONTRAST PROBE, AND THE ONE WAY IT WORKS.
 *
 * Tailwind v4 emits `oklch()`. Two probes that look right and are not:
 *
 *   1. parse `getComputedStyle(el).color` as `rgb()` — Chromium hands back the
 *      `oklch()` string and the parse produces confident nonsense.
 *   2. set `ctx.fillStyle = colour` and READ IT BACK — Chromium ACCEPTS the
 *      oklch string and returns it verbatim, so `0.446 0.03 256.802` gets parsed
 *      as if it were RGB and a perfectly legible body colour reports ~1:1.
 *
 * 🔴 The only thing that resolves a colour is making the GPU paint it:
 * `fillRect`, then `getImageData` one pixel. That is what `px()` below does.
 *
 * A ratio near 1:1, or a whole page "failing", is bug 2 and not a finding. If
 * you ever see that again, fix the probe before you touch a colour.
 *
 * ── And the second half, which a naive probe also gets wrong ────────────────
 *
 * Half this app's surfaces are TRANSLUCENT — `dark:bg-amber-400/10`,
 * `dark:border-white/15`, `bg-brand/20`. Compositing one pixel of an `rgba()`
 * over an assumed white would report the light-mode answer for a dark-mode
 * surface. So every colour is resolved for its ALPHA too, by painting it over
 * black and over white and solving the two equations:
 *
 *     over white: Cw = a·C + (1-a)·255
 *     over black: Cb = a·C
 *       ⇒  a = 1 - (Cw - Cb)/255,  C = Cb/a
 *
 * and the element's effective background is built by compositing every ancestor
 * background from the document down, which is what a browser actually does.
 */
function auditProbe({ items, big, strict }) {
  // One canvas, reused. willReadFrequently keeps getImageData off the GPU path.
  const cv = document.createElement('canvas')
  cv.width = 2
  cv.height = 1
  const ctx = cv.getContext('2d', { willReadFrequently: true })

  /** Paint `colour` over `under` and read the one pixel back. */
  function px(colour, under) {
    ctx.clearRect(0, 0, 2, 1)
    ctx.fillStyle = under
    ctx.fillRect(0, 0, 2, 1)
    ctx.fillStyle = colour
    // 🔴 fillRect, then getImageData. Reading ctx.fillStyle back is NOT this.
    ctx.fillRect(0, 0, 2, 1)
    const d = ctx.getImageData(0, 0, 1, 1).data
    return [d[0], d[1], d[2]]
  }

  /** Resolve any CSS colour string to straight {r,g,b,a}, alpha included. */
  function resolve(colour) {
    if (!colour || colour === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
    const w = px(colour, '#ffffff')
    const b = px(colour, '#000000')
    const a = 1 - (w[0] - b[0]) / 255
    if (a <= 0.004) return { r: 0, g: 0, b: 0, a: 0 }
    return { r: b[0] / a, g: b[1] / a, b: b[2] / a, a }
  }

  const over = (fg, bg) => ({
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  })

  const lum = ({ r, g, b }) => {
    const f = (v) => {
      const s = v / 255
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
  }

  const ratio = (x, y) => {
    const a = lum(x)
    const b = lum(y)
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
  }

  /** The background a browser would actually paint behind this element. */
  function backdrop(el) {
    const stack = []
    for (let n = el; n; n = n.parentElement) stack.push(n)
    // The document's own canvas colour is the floor.
    let base = resolve(getComputedStyle(document.documentElement).backgroundColor)
    if (base.a === 0) base = resolve(getComputedStyle(document.body).backgroundColor)
    let acc = base.a === 0 ? { r: 255, g: 255, b: 255, a: 1 } : { ...base, a: 1 }
    for (const n of stack.reverse()) {
      const bg = resolve(getComputedStyle(n).backgroundColor)
      if (bg.a > 0) acc = over(bg, acc)
    }
    return acc
  }

  // 🔴 ONE definition of visible — `installVisible`, shared with `auditHit`.
  // Not a local copy: the two probes holding their own ideas of "visible" is
  // the exact drift this file already lived through once.
  const paints = window.__csVisible
  if (typeof paints !== 'function') throw new Error('__csVisible is missing — see installVisible()')

  const out = []
  for (const item of items) {
    // 🔴 The FIRST VISIBLE match, not the first match — and the count of
    // visible matches, because the header's rule ("must be 1") was only ever a
    // comment and nothing enforced it.
    //
    // This screen renders its "How … works" popups as CLOSED `<dialog>`s that
    // sit in the DOM the whole time, each with its own h2, sections and list
    // icons. So `[data-welcome-screen] h2` resolves to three nodes, two of them
    // hidden. Taking the first match meant a selector was correct only by luck
    // of document order; a dialog moved earlier in the tree would have silently
    // re-pointed the headline assertion at "How your privacy works" and still
    // printed PASS. Taking the first match AND bailing when it is hidden was
    // worse still: it reported `found: false`, which prints as a SKIP, so a
    // live element behind a hidden duplicate looked like missing markup.
    const matches = [...document.querySelectorAll(item.sel)]
    const visible = matches.filter(paints)
    if (visible.length === 0) {
      out.push({ ...item, found: false, matched: matches.length })
      continue
    }
    // 🔴 `strict` is opt-in, and only WELCOME_ITEMS passes it. Several visible
    // matches is a BUG there — the header's rule is one element per label — but
    // it is the normal case elsewhere: "an option row's label" matches every
    // row in the picker, and measuring the first is the intent. Enforcing
    // uniqueness everywhere turned those rows red on the first run of this
    // change, which is how this flag came to exist.
    if (strict && visible.length > 1) {
      out.push({ ...item, found: true, ambiguous: visible.length })
      continue
    }
    const el = visible[0]
    const cs = getComputedStyle(el)
    const fgRaw = item.icon ? (cs.stroke !== 'none' && cs.stroke ? cs.stroke : cs.color) : cs.color
    const fg = resolve(fgRaw)
    const bg = backdrop(el)
    const composited = over(fg, bg)
    const size = parseFloat(cs.fontSize) || 16
    const weight = parseInt(cs.fontWeight, 10) || 400
    const isBig = !item.icon && (size >= 24 || (size >= 18.66 && weight >= 700))
    out.push({
      ...item,
      found: true,
      ratio: Math.round(ratio(composited, bg) * 100) / 100,
      need: item.icon ? 3 : isBig && big ? 3 : 4.5,
      big: isBig,
      size: Math.round(size),
      raw: String(fgRaw).slice(0, 40),
      text: (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 48),
    })
  }
  return out
}

/**
 * elementFromPoint at a control's centre: does a click actually land on it?
 *
 * 🔴 The FIRST VISIBLE match, not `document.querySelector`. This function kept
 * the naive version after `auditProbe` had already been fixed, and the two
 * disagreeing is how a selector ends up correct by luck of document order:
 * `[data-welcome-screen] a[href]` resolves to three anchors here, because the
 * two "How … works" popups are CLOSED `<dialog>`s that sit in the DOM the
 * whole time and carry links of their own. Pick a hidden one and the result is
 * a `zero-size box` FAIL that reads exactly like a broken control — or, worse,
 * a hidden element that happens to have a box, hit-tested at a point nobody
 * can click, reporting whatever is painted there instead.
 *
 * `visible` is reported back so a reader can see when a label names one of
 * several live controls. That is legitimate for `[role="option"]` — five rows,
 * and the first is the intent — and a flaw in a selector that means to name
 * exactly one, so it is printed either way rather than judged here.
 */
function auditHit({ sels }) {
  const paints = window.__csVisible
  if (typeof paints !== 'function') throw new Error('__csVisible is missing — see installVisible()')
  return sels.map(({ sel, label }) => {
    const matches = [...document.querySelectorAll(sel)]
    const shown = matches.filter(paints)
    const counts = { matched: matches.length, visible: shown.length }
    if (shown.length === 0) return { label, found: false, ...counts }
    const el = shown[0]
    const r = el.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) return { label, found: true, ok: false, why: 'zero-size box', ...counts }

    /**
     * 🔴 The question this function asks is "once the reader has this control
     * in front of them, does a click land on it?" — never "is it in front of
     * them right now". Two cases proved that the old test could not tell the
     * difference, and BOTH were found the day `WELCOME_ITEMS` was re-pointed
     * at version 2, because both controls were ones nothing had reached before:
     *
     *   · the speak item's trigger at 390 straddles the fold — `top 837` in an
     *     844 viewport. `r.top > innerHeight` is FALSE, so the old code did not
     *     scroll, and the centre at 847 then failed the off-screen guard. The
     *     privacy trigger, further down and fully past the fold, scrolled and
     *     passed. A control was reported broken for being one row higher than
     *     one that was fine.
     *   · "Got it" in the participation popup at 390 is clipped by the DIALOG's
     *     own `overflow-y-auto`, not by the viewport: its box is at 780-830 and
     *     the dialog's visible bottom is 802, so its rect is inside the window
     *     while its centre is outside the scroll box. elementFromPoint returned
     *     `dialog.m-auto` — which reads exactly like the PR #92 overlay bug and
     *     is nothing of the kind.
     *
     * So: hit-test where it rests, and only if that misses, scroll and ask once
     * more. `scrollIntoView` walks EVERY scrollable ancestor, so it handles the
     * page and the dialog with one call. 🔴 This does not soften the PR #92
     * check — an element under a transparent overlay is still covered after
     * scrolling, so that assertion goes red exactly as before. Re-proved the
     * same way the clause below was: `pointer-events: none` on the picker input
     * mid-run still goes red.
     */
    const hitAt = (box) => {
      const cy = box.top + box.height / 2
      if (cy < 0 || cy > window.innerHeight) return null
      return document.elementFromPoint(box.left + box.width / 2, cy)
    }
    const lands = (el2, at2) => !!at2 && (at2 === el2 || el2.contains(at2))

    let r2 = r
    let at = hitAt(r2)
    if (!lands(el, at)) {
      el.scrollIntoView({ block: 'center' })
      r2 = el.getBoundingClientRect()
      at = hitAt(r2)
    }
    const cy = r2.top + r2.height / 2
    if (cy < 0 || cy > window.innerHeight) return { label, found: true, ok: false, why: `off-screen (top ${Math.round(r2.top)})`, ...counts }
    return {
      label,
      found: true,
      ...counts,
      /**
       * 🔴 `at === el || el.contains(at)` — and NOT `at.contains(el)`, which a
       * first draft of this function also allowed and which quietly made the
       * whole assertion vacuous. An element covered by a transparent ANCESTOR
       * — which is the PR #92 shape, a padded content layer at `z-10` over a
       * credit link — returns that ancestor from elementFromPoint, and an
       * ancestor contains its own descendant by definition. The permissive
       * clause therefore reports a blocked control as reachable. Proved by
       * setting `pointer-events: none` on the picker input mid-run: with the
       * third clause the assertion stayed green; without it, it goes red.
       */
      ok: !!at && (at === el || el.contains(at)),
      size: `${Math.round(r2.width)}x${Math.round(r2.height)}`,
      // 🔴 WHICH element was hit, in its own words. A size alone cannot settle
      // that, and a label like "the sign-in link" is this file's own wording,
      // not the page's.
      text: (el.innerText || el.textContent || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 40),
      blockedBy: at ? `${at.tagName.toLowerCase()}.${String(at.className || '').split(' ')[0]}` : 'nothing',
    }
  })
}

/**
 * 🔴 THE HELP LINE IS INVISIBLE IN BOTH MOUNTS, AND THAT IS THE WHOLE POINT.
 *
 * This file used to say, in the WELCOME_ITEMS note #172 left behind, that
 * nothing measured "the compact picker's visible help line". There is no such
 * thing. `PlacePicker` renders that `<p>` with `sr-only` unless
 * `hero && !hideHelp`, and the app has exactly two mounts:
 *
 *   WelcomeScreen   size="hero"     hideHelp        -> sr-only
 *   PlaceStrip      size="compact"  (hero is false) -> sr-only
 *
 * So the visible branch of that ternary is dead code as the app ships, and
 * measured live in all four cells the line is 1x1, `position: absolute`,
 * `clip-path: inset(50%)`, in the compact picker exactly as in the hero one.
 * The earlier note was wrong in both halves: there was no visible line to
 * re-point at, and a probe does reach that screen — `auditPlace` opens the
 * compact picker already.
 *
 * ── What that leaves, which is a real check and not a consolation ───────────
 *
 * A line nobody can see is a line whose only reader is a screen reader, and
 * every way it can break is silent. #172 established that `sr-only` text must
 * not be contrast-measured, because a ratio for text nobody sees is an
 * assertion about nothing. This is the other half of the same fact: the line
 * still has to WORK for the reader it is for.
 *
 *   · `aria-describedby` has to resolve. An id that names nothing is not an
 *     error anywhere — the attribute is simply ignored, the field is left with
 *     no description, and nothing on screen changes.
 *   · it has to still say something.
 *   · it has to stay IN the accessibility tree. `sr-only` keeps it there;
 *     `display: none`, `visibility: hidden` and `aria-hidden="true"` do not,
 *     and all three look identical to a sighted reader and to every screenshot
 *     in this repo. "Hidden" is the trap: one kind of hidden is the design and
 *     three are the bug.
 *
 * And if the visible branch is ever turned on, the contrast check that #172
 * removed comes back by itself — the probe runs only when the line paints, so
 * nobody has to remember to re-add it.
 */
function auditDescribedBy({ picker }) {
  const root = document.querySelector(picker)
  if (!root) return { found: false, why: `no element matched ${picker}` }
  const input = root.querySelector('input[role="combobox"]')
  if (!input) return { found: false, why: `${picker} has no input[role="combobox"]` }
  const id = input.getAttribute('aria-describedby')
  const help = id ? document.getElementById(id) : null
  if (!help) return { found: true, wired: false, id: id ?? '(no aria-describedby at all)' }

  const where = (n) => n.tagName.toLowerCase() + (n.id ? `#${n.id}` : '')
  let removed = null
  for (let n = help; n; n = n.parentElement) {
    const cs = getComputedStyle(n)
    if (cs.display === 'none') { removed = `display:none on ${where(n)}`; break }
    // 🔴 Only on the element itself: `visibility` INHERITS, so its own computed
    // value already answers for its ancestors — and a descendant is allowed to
    // declare `visible` again, which would make an ancestor walk lie.
    if (n === help && (cs.visibility === 'hidden' || cs.visibility === 'collapse')) {
      removed = `visibility:${cs.visibility} on ${where(n)}`
      break
    }
    if (n.getAttribute('aria-hidden') === 'true') { removed = `aria-hidden="true" on ${where(n)}`; break }
  }

  const paints = window.__csVisible
  return {
    found: true,
    wired: true,
    id,
    text: (help.textContent || '').replace(/\s+/g, ' ').trim(),
    removed,
    visible: typeof paints === 'function' ? paints(help) : null,
  }
}

/**
 * The same three assertions for either mount, plus the contrast check that
 * only exists while the line is visible — which, today, is never.
 */
async function auditHelpLine(page, picker, which, tag) {
  const r = await page.evaluate(auditDescribedBy, { picker })
  if (!r.found) {
    aSkip(`a11y ${tag} · ${which} help line`, r.why)
    return
  }
  // The state is in the LABEL, because `aCheck` prints a detail only on FAIL
  // and "which kind of hidden is this" is the one thing a reader wants here.
  const state = r.visible === true ? 'visible' : 'sr-only'
  aCheck(
    `a11y ${tag} · ${which} help line is wired to the input (${state})`,
    r.wired,
    `aria-describedby is ${r.id} and nothing in the document has that id — the attribute is ` +
      'silently ignored, the field keeps no description, and the screen looks exactly the same',
  )
  if (!r.wired) return
  aCheck(
    `a11y ${tag} · ${which} help line still says what the field accepts`,
    r.text.length > 0,
    'the element resolves and is empty',
  )
  aCheck(
    `a11y ${tag} · ${which} help line is still in the accessibility tree`,
    r.removed === null,
    `${r.removed} — sr-only hides it from sight and KEEPS it for a screen reader; this does neither`,
  )
  if (r.visible) {
    // Dead today. It costs one probe and it means the removed assertion comes
    // back on its own the day `hideHelp` or `size` changes.
    const seen = await page.evaluate(auditProbe, {
      items: [{ sel: `[id="${r.id}"]`, what: `${which} help line` }],
      big: true,
    })
    for (const h of seen) {
      if (!h.found) continue
      aCheck(
        `contrast ${tag} · ${h.what} — ${h.ratio}:1 (needs ${h.need}) ${h.size}px`,
        h.ratio >= h.need,
        `computed "${h.raw}" over its composited backdrop · "${h.text}"`,
      )
    }
  }
}

/**
 * The compact picker's VISIBLE surface, which until now was one hit-test on
 * its input and nothing else — on a control that is the only way to change
 * place at every breakpoint, on every tab.
 *
 * 🔴 The search pin is measured with the list CLOSED and under `strict`,
 * because `[data-place-picker="compact"] svg` resolves to ONE node closed and
 * SIX with five rows showing — the pin plus one per row. Measured in that
 * state it would be an arbitrary row's pin wearing the search pin's label,
 * which is the failure this file has now written down three times. `strict`
 * turns that into a red line rather than a plausible number.
 */
const COMPACT_CLOSED_ITEMS = [
  { sel: `${COMPACT_PICKER} input[role="combobox"]`, what: "the compact picker's input text" },
  { sel: `${COMPACT_PICKER} svg`, what: "the compact picker's search pin", icon: true },
  { sel: `${COMPACT_PICKER} button`, what: "the compact picker's Cancel" },
]

/** Is anything on this screen animating, and does the app see the preference? */
function auditMotion() {
  const running = document
    .getAnimations()
    .filter((a) => a.playState === 'running')
    .map((a) => `${a.effect?.target?.tagName?.toLowerCase() ?? '?'}.${String(a.effect?.target?.className || '').split(' ')[0]}`)
  const moving = [...document.querySelectorAll('[data-welcome-screen] *, [data-place-picker] *')]
    .filter((el) => {
      const cs = getComputedStyle(el)
      const dur = (s) => s.split(',').some((v) => parseFloat(v) > 0)
      return dur(cs.transitionDuration) || dur(cs.animationDuration)
    })
    .map((el) => `${el.tagName.toLowerCase()}.${String(el.className || '').split(' ')[0]}`)
  return {
    // 🔴 Asserted. `prefers-reduced-motion` IS consumed by CSS here (unlike the
    // colour scheme, which the cookie bootstrap owns), so Playwright's
    // reducedMotion emulation does work — but a run that does not confirm the
    // media query matched is the same vacuous shape as an unasserted theme.
    matched: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    running,
    moving: [...new Set(moving)],
  }
}

/** The roster the sidebar is RENDERING, for the one read no script can do. */
function auditRoster() {
  const body = document.body.innerText || ''
  const i = body.search(/Representing This Community/i)
  if (i < 0) return { present: false }
  return {
    present: true,
    text: body.slice(i, i + 700).replace(/\s+/g, ' ').trim(),
  }
}

/**
 * The welcome screen's probe list. Every line the plan names, by selector.
 *
 * 🔴 EACH SELECTOR MUST RESOLVE TO THE ELEMENT ITS LABEL NAMES. The probe
 * measures the first VISIBLE match and, because this list passes `strict`,
 * goes red rather than choosing when there is more than one — but neither
 * guard can tell a legible wrong element from the right one. A descendant
 * selector plus `:last-of-type` is the trap, because `:last-of-type` is scoped
 * to each element's own SIBLINGS rather than to the match set: `header
 * p:last-of-type` matched two nodes here, and the first was the 18px "Civic
 * Spaces" wordmark nested in a div, not the 14px strapline beneath it. So the
 * assertion printed "the strapline under the mark — N:1" while measuring
 * something else, at a size that scored it against the 3:1 large-text floor
 * instead of 4.5:1.
 *
 * That is worse than a missing assertion. A missing one is silent; this one
 * reports a PASS on a line it never looked at, and a reader believes it. Proved
 * by breaking the real strapline to 2.6:1 light / 2.35:1 dark — all 140
 * assertions stayed green. `header > p` is the child combinator, which excludes
 * the nested wordmark and leaves exactly one match.
 *
 * The sign-in sentence was simply absent, and it is the one that carries BOTH
 * WALLS for a returning member ("an account without one opens none yet"). It
 * shares a parent with the EV footer, so `:last-of-type` claimed the footer and
 * nothing claimed it. Added as `:first-of-type`, the symmetric half.
 *
 * When you add a line here, confirm what it resolves to on the live page before
 * trusting the PASS — `document.querySelectorAll(sel).length` must be 1.
 */
/**
 * 🔴 RE-POINTED for the landing-page welcome screen. The list above described
 * the screen this one replaced, and five of its selectors matched nothing
 * afterwards. They did not go red — they went SILENT, printing SKIP, while the
 * summary line still read `0 FAIL`. Measured: 136 PASS / 10 SKIP before the
 * rewrite, 116 PASS / 30 SKIP after, so twenty live contrast assertions stopped
 * existing and the run still looked clean. A guard that reports a skip as part
 * of a green total is worse than one that was never written.
 *
 * What changed, and why each is what it is:
 *   · there is no `<header>` and no wordmark strapline — the line above the
 *     headline is now the eyebrow, so that is what the old slot measures.
 *   · the blockquote is GONE. Chris's line and its attribution are not in this
 *     design at all, so both entries are REMOVED rather than re-pointed.
 *     Re-pointing a deleted element at the nearest survivor is how a label
 *     starts naming something it never measured.
 *   · the sign-in sentence and the EV footer still exist, one level deeper.
 *   · the three cards used to be covered by `section:last-of-type`, which is
 *     the PRIVACY card only. Cards 1 and 2 — and card 2's "One person. One
 *     voice." kicker — were never measured by anything. They are now.
 *
 * 🔴 The icon entry is BACK, and the note that dropped it was wrong on both
 * counts. It said the old shape — `section:last-of-type span svg` — "resolves
 * to six visible nodes" and that restoring it "means giving the icon its own
 * `data-*` hook in WelcomeScreen.tsx — a component change". Measured: six
 * MATCHED and exactly ONE visible, because five of the six live in a closed
 * `<dialog>`; and `section:nth-of-type(N) > span svg` is 1/1 in every cell,
 * popup open or shut, with no component change at all.
 *
 * The child combinator is the whole fix, and this file had already written
 * that lesson down two paragraphs above for `header > p`. A card's icon tile
 * is a direct child of its `<section>`; the popup's copy of the same tile is
 * several levels down inside the `<dialog>`. Dropping an entry because a
 * DESCENDANT selector was ambiguous, and blaming the component for it, is how
 * three icons stayed unmeasured — the privacy one that was there before, and
 * the two that never had an entry at all.
 *
 * Every selector below was verified live at 1440 AND 390, in dark, to resolve
 * to exactly ONE VISIBLE element holding the text its label names. That check
 * is not optional — see the header above.
 *
 * ── 🔴 RE-POINTED AGAIN for WelcomeScreenV2 (2026-12-04) ────────────────────
 *
 * The version-2 layout kept the `[data-welcome-screen]` hook and moved
 * everything under it, and this list did not follow. Measured on one machine,
 * like for like: **368 PASS / 0 FAIL / 18 SKIP** on the screen this replaced
 * against **252 PASS / 12 FAIL / 66 SKIP** on the new one. 116 assertions
 * stopped running on the screen they exist for.
 *
 * Twelve of those went red and were easy to see. The thirteenth did not, and
 * is the one worth reading twice: `div:has(> h2) > p:first-of-type` — "the
 * eyebrow above the headline" — kept PASSING at 7.23:1. Version 2 has no
 * eyebrow. With the eyebrow deleted, `p:first-of-type` falls through to the
 * LEAD, which the very next entry already measures, so the run reported the
 * same element twice under two names and called one of them by the name of
 * something that is not on the page. That is this comment block's own warning
 * from the rewrite above — "re-pointing a deleted element at the nearest
 * survivor is how a label starts naming something it never measured" — arriving
 * by itself, with nobody having to re-point anything. A deleted element does
 * not reliably produce a SKIP; a positional selector will happily find its
 * neighbour. So the eyebrow entry is REMOVED, not re-pointed, and so are the
 * two other entries whose elements version 2 does not have.
 *
 * The three items are addressed by `data-welcome-item` now, for the reason
 * written beside it in `WelcomeScreenV2.tsx`: the row is heterogeneous — one
 * `<button>` and two `<section>`s — so `section:nth-of-type(N)` cannot reach
 * the first item at all and counts the other two one place early. That is not
 * a selector that needs narrowing; it is a selector that cannot be written
 * positionally, which is the case the "give the element its own data-* hook"
 * advice in `auditProbe` is actually for. The child combinator still does the
 * work INSIDE each item (`> span:first-child svg` is the icon tile, never the
 * trigger's chevron and never the closed popup's copy of the same tile).
 */
const WELCOME_ITEMS = [
  { sel: '[data-welcome-screen] h2', what: 'the headline' },
  { sel: '[data-welcome-screen] h2 + p', what: 'the lead body copy' },
  { sel: '[data-place-picker="hero"] label', what: "the picker's visible label" },
  { sel: '[data-place-picker="hero"] input[role="combobox"]', what: "the picker's input text" },
  // 🔴 "the picker's help line" is GONE, and not because the line is gone.
  // `WelcomeScreen` passes `hideHelp`, so `PlacePicker` renders that `<p>` with
  // `sr-only` — it is on the page for a screen reader and invisible to everyone
  // else, by design. The old `paints()` called its 1×1 clipped box visible and
  // reported `7.56:1 PASS` (light) / `6.82:1` (dark) for text nobody can see,
  // four times a run. Measuring it is not a weaker check than measuring it
  // correctly; it is a check of nothing wearing a PASS.
  //
  // 🔴 The note that stood here was WRONG, twice. It said nothing re-pointed at
  // "the compact picker's visible help line, because no probe reaches that
  // screen". There is no visible help line anywhere — the compact mount has
  // `hero === false`, so it gets `sr-only` too, measured 1x1 and clipped in all
  // four cells — and `auditPlace` opens the compact picker already. What the
  // line actually needed was an assertion aimed at its real reader, which is
  // `auditDescribedBy`, run against BOTH mounts.
  // 🔴 The label used to end "which carries both walls". It does not and never
  // did on this screen — the sentence is "Already a member? Sign in", and both
  // walls are stated in the participation popup. A label that claims more than
  // the element says is the same defect as a selector pointing at the wrong
  // node: a reader takes the PASS as evidence for the claim in the label.
  { sel: '[data-welcome-screen] div:has(> h2) > p:last-of-type', what: 'the sign-in sentence' },
  // 🔴 `> span:first-child` is load-bearing here, not insurance. Each item's
  // root holds TWO direct-child spans — the icon tile, then the span wrapping
  // the title, summary and the affordance line with its chevron. The
  // descendant form `[data-welcome-item="speak"] span svg` is 2
  // VISIBLE and goes red under `strict`; `> span:first-child svg` is 1/1 in
  // every cell, popup open or shut. The closed popup's copy of the same tile
  // sits several levels down inside the `<dialog>` and is excluded either way.
  { sel: '[data-welcome-item="explore"] > span:first-child svg', what: "the explore item's icon", icon: true },
  { sel: '[data-welcome-item="speak"] > span:first-child svg', what: "the speak item's icon", icon: true },
  { sel: '[data-welcome-item="privacy"] > span:first-child svg', what: "the privacy item's icon", icon: true },
  // These ARE headings again — real `<h3>`s, as of the change that stopped the
  // explore item's root being a `<button>`. The label still says "title"
  // because what this entry measures is the contrast of a line of text, and
  // the outline is a separate claim with its own assertion further down. The
  // note that stood here said flatly "They are not" in the outline; that was
  // true for four days and is the reason the assertion below exists.
  { sel: '[data-welcome-item="explore"] [data-welcome-item-title]', what: "the explore item's title" },
  { sel: '[data-welcome-item="explore"] [data-welcome-item-summary]', what: "the explore item's summary" },
  { sel: '[data-welcome-item="speak"] [data-welcome-item-title]', what: "the speak item's title" },
  { sel: '[data-welcome-item="speak"] [data-welcome-item-summary]', what: "the speak item's summary" },
  { sel: '[data-welcome-item="privacy"] [data-welcome-item-title]', what: "the privacy item's title" },
  { sel: '[data-welcome-item="privacy"] [data-welcome-item-summary]', what: "the privacy item's summary" },
  // 🔴 The affordance line — the thing that says an item is pressable. Measured
  // on all three because the point of it is that the row looks UNIFORM: if
  // those three stop matching each other the affordance has failed, whatever
  // each one measures alone. All three are real `<button>`s — the explore
  // item's carries the whole card's click through a stretched `after:` box,
  // which is what let its root stop being a button and the titles go back
  // into the outline.
  // Brand teal on a card, so the ratio is the same one the sign-in link runs
  // at; `big` does not apply, 14px semibold needs the full 4.5.
  { sel: '[data-welcome-item="explore"] [data-welcome-item-affordance]', what: "the explore item's affordance" },
  { sel: '[data-welcome-item="speak"] [data-welcome-item-affordance]', what: "the speak item's affordance" },
  { sel: '[data-welcome-item="privacy"] [data-welcome-item-affordance]', what: "the privacy item's affordance" },
  // 🔴 REMOVED, not re-pointed, because version 2 does not have them:
  //   · "the one-person-one-voice kicker" — the `note` prop went with the old
  //     Feature card. The sentence survives inside the participation popup's
  //     third point, which `DIALOG_ITEMS` measures as part of that list.
  //   · "the never-stores-your-address line" — the footer's second line is
  //     gone; the footer is now the strapline alone. 🔴 Worth saying plainly,
  //     because deleting an assertion is not the same as the claim being
  //     retired: "Civic Spaces never stores your address" is no longer stated
  //     anywhere a visitor can read without opening the privacy popup, which
  //     now says the address "is stored separately, in your Empowered.vote
  //     account". That is an editorial call and not this file's to make — but
  //     it is a call, so it is written down here rather than vanishing with
  //     the selector that used to prove the line was legible.
  { sel: '[data-welcome-screen] > div > div:last-of-type', what: 'the EV strapline footer' },
]

async function auditWelcome(theme, vp, tag) {
  const { ctx, page } = await freshContext(theme, vp)
  await page.goto(`${ORIGIN}/?signedout=1`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector(WELCOME, { timeout: 25000 })
  await untilSettled(page, welcomeSig, null, 10000)
  await assertTheme(page, theme, `audit ${tag}`)

  // ── Contrast, the welcome screen ──
  const items = await page.evaluate(auditProbe, { items: WELCOME_ITEMS, big: true, strict: true })
  for (const r of items) {
    if (!r.found) {
      aSkip(
        `contrast ${tag} · ${r.what}`,
        `no visible element matched ${r.sel}` +
          (r.matched ? ` (${r.matched} hidden match${r.matched === 1 ? '' : 'es'})` : ''),
      )
      continue
    }
    if (r.ambiguous) {
      // Red, not a skip. The header's rule is that a selector resolves to ONE
      // element; several visible matches means the label names something the
      // probe did not necessarily measure, and a PASS there is a lie.
      aCheck(
        `contrast ${tag} · ${r.what} — selector is ambiguous`,
        false,
        `${r.sel} resolves to ${r.ambiguous} VISIBLE elements; it must resolve to 1. ` +
          'Narrow it, or give the element its own data-* hook.',
      )
      continue
    }
    aCheck(
      `contrast ${tag} · ${r.what} — ${r.ratio}:1 (needs ${r.need}) ${r.size}px${r.big ? ' large' : ''}`,
      r.ratio >= r.need,
      `computed "${r.raw}" over its composited backdrop · "${r.text}"`,
    )
  }

  // The hero picker's help line: sr-only here because WelcomeScreen passes
  // `hideHelp`, so what is asserted is that it still works for the reader it
  // is for. See `auditDescribedBy`.
  await auditHelpLine(page, HERO_PICKER, 'the hero picker’s', tag)

  // ── Hit-test the PRIMARY action FIRST, before anything has to click it ──
  // 🔴 Order matters and this is the second lesson the revert matrix taught.
  // The hit-test used to sit after `typeInto`, so making the input unclickable
  // — the one bug this assertion exists for — stopped the run at the typing
  // instead of failing at the assertion.
  const firstHits = await page.evaluate(auditHit, {
    sels: [
      { sel: `${HERO_PICKER} input[role="combobox"]`, label: 'the picker input' },
      { sel: '[data-welcome-screen] a[href]', label: "the welcome screen's sign-in link" },
      { sel: '[data-welcome-item="explore"]', label: 'the explore item, which is itself a control' },
    ],
  })
  for (const h of firstHits) {
    if (!h.found) { aSkip(`hit ${tag} · ${h.label}`, hitSkip(h)); continue }
    aCheck(`hit ${tag} · ${h.label} (${h.size})${hitWhich(h)}`, h.ok, hitDetail(h))
  }

  // ── Every item SAYS it does something ──
  // 🔴 A hard check, not the SKIP the contrast table would give. Delete an
  // affordance line and `WELCOME_ITEMS` reports "no visible element matched"
  // — which lands in the SKIP column, where a reader scanning for red sees
  // nothing. That is the same blindness that let `section:nth-of-type(N)`
  // survive this screen's rewrite, and the explore item is exactly where it
  // bites: its card was pressable with nothing at rest saying so for the whole
  // of #195, and no assertion on this screen could have told anyone.
  //
  // Counted, not matched one at a time, because the claim is about the ROW:
  // three items, three visible affordances. Two would mean the row has gone
  // back to looking like one card is decoration.
  const affordances = await page.evaluate(() => {
    const paints = window.__csVisible
    const items = [...document.querySelectorAll('[data-welcome-item]')]
    return {
      items: items.length,
      shown: items.filter((el) => {
        const a = el.querySelector('[data-welcome-item-affordance]')
        return !!a && paints(a)
      }).length,
    }
  })
  aCheck(
    `explore ${tag} · all ${affordances.items} items carry a visible affordance line`,
    affordances.items === 3 && affordances.shown === 3,
    `${affordances.shown} of ${affordances.items} items have a visible ` +
      '[data-welcome-item-affordance]; expected 3 of 3. An item that acts on a click and ' +
      'shows nothing at rest reads as decoration — hover and cursor:pointer are not an ' +
      'answer, since neither exists on a touch device.',
  )

  // ── The three item titles are in the DOCUMENT OUTLINE ──
  // 🔴 Two claims, and the second is the one with teeth.
  //
  //   · the title is a heading ELEMENT. It was a `<span>` for four days,
  //     because the explore item's root was a `<button>` and phrasing content
  //     is all a button may hold, so this screen shipped an `<h2>` with
  //     nothing under it.
  //   · and it is NOT inside a `<button>`. ARIA gives `button` presentational
  //     children: every role and every heading inside one is dropped before it
  //     reaches a screen reader. So the obvious repair —
  //     `role="heading" aria-level="3"` on the three spans — would have worked
  //     on the two `<section>` items and done NOTHING on the one item it was
  //     added for, while every reasonable assertion went green. A check that
  //     only looks for the heading cannot tell that apart from a real fix;
  //     this is why the ancestor is checked and not just the tag.
  const outline = await page.evaluate(() => {
    const paints = window.__csVisible
    return [...document.querySelectorAll('[data-welcome-item]')].map((el) => {
      const t = el.querySelector('[data-welcome-item-title]')
      return {
        key: el.getAttribute('data-welcome-item'),
        tag: t ? t.tagName.toLowerCase() : null,
        shown: !!t && paints(t),
        inButton: !!t && !!t.closest('button'),
      }
    })
  })
  aCheck(
    `outline ${tag} · the row has 3 items`,
    outline.length === 3,
    `found ${outline.length} [data-welcome-item] elements, expected 3`,
  )
  for (const o of outline) {
    aCheck(
      `outline ${tag} · the ${o.key} item's title is an exposed heading (<${o.tag}>)`,
      /^h[1-6]$/.test(o.tag || '') && o.shown && !o.inButton,
      !o.tag
        ? 'no [data-welcome-item-title] inside this item'
        : !/^h[1-6]$/.test(o.tag)
          ? `the title is a <${o.tag}>, not a heading element — the item is out of the document outline`
          : o.inButton
            ? `the title is a <${o.tag}> but it sits inside a <button>, whose children ARIA treats as ` +
              'presentational — the heading is dropped before any screen reader sees it, so this is ' +
              'out of the outline exactly as a <span> would be'
            : 'the title is a heading but nothing visible renders for it',
    )
  }

  // ── The explore item DOES something ──
  // 🔴 It is the only control on this screen that nothing had ever asserted,
  // and it is the #133 shape exactly: a whole card that is a `<button>`, looks
  // identical to the two beside it, and whose entire job — move focus to the
  // picker — is invisible to `tsc -b`, to every PNG, and to a hit-test, which
  // proves a click LANDS and never that it does anything. Delete the onClick
  // and the card still renders, still hit-tests, still photographs.
  //
  // Asserted on `document.activeElement`, not on a scroll position: the scroll
  // is `behavior: 'smooth'` and at 1440 the picker is already on screen, so
  // there may be nothing to scroll. Focus is the part that is true in all four
  // cells, and it is also the part a keyboard user depends on.
  await guarded(`the explore item ${tag}`, async () => {
    await page.locator('[data-welcome-item="explore"]').click()
    const focused = await until(
      page,
      () => {
        const el = document.activeElement
        return !!el && el.matches('[data-place-picker="hero"] input[role="combobox"]')
      },
      null,
      3000,
    )
    aCheck(
      `explore ${tag} · the explore item moves focus into the picker`,
      focused,
      'clicked the explore item and focus is still elsewhere — the card renders and hit-tests, ' +
        'but its one job (focusSearch) no longer happens',
    )
  })

  // ── Contrast, the picker with a list open, plus the option row's hit-test ──
  await guarded(`the open-list group ${tag}`, async () => {
    await typeInto(page, HERO_PICKER, PLACE_QUERY)
    const open = await page.evaluate(auditProbe, {
      items: [
        { sel: `${HERO_PICKER} [role="option"]`, what: "an option row's label" },
        { sel: `${HERO_PICKER} [role="option"] svg`, what: "an option row's pin", icon: true },
      ],
      big: true,
    })
    for (const r of open) {
      if (!r.found) { aSkip(`contrast ${tag} · ${r.what}`, `no visible element matched ${r.sel}`); continue }
      aCheck(`contrast ${tag} · ${r.what} — ${r.ratio}:1 (needs ${r.need})`, r.ratio >= r.need, `"${r.raw}"`)
    }
    const rowHit = await page.evaluate(auditHit, {
      sels: [{ sel: `${HERO_PICKER} [role="option"]`, label: 'the first option row' }],
    })
    for (const h of rowHit) {
      if (!h.found) { aSkip(`hit ${tag} · ${h.label}`, hitSkip(h)); continue }
      aCheck(`hit ${tag} · ${h.label} (${h.size})${hitWhich(h)}`, h.ok, hitDetail(h))
    }
  })

  // ── The honest line ──
  await guarded(`the no-results group ${tag}`, async () => {
    await typeInto(page, HERO_PICKER, NO_MATCH, { expectOptions: false })
    await page.waitForSelector(PROBLEM, { timeout: 15000 })
    const honest = await page.evaluate(auditProbe, { items: [{ sel: PROBLEM, what: 'the "nothing matched" line' }], big: true })
    for (const r of honest) {
      if (!r.found) { aSkip(`contrast ${tag} · ${r.what}`, 'not rendered'); continue }
      aCheck(`contrast ${tag} · ${r.what} — ${r.ratio}:1 (needs ${r.need})`, r.ratio >= r.need, `"${r.raw}" · "${r.text}"`)
    }
  })

  await ctx.close()
}

/**
 * 🔴 THE TWO "HOW … WORKS" POPUPS, WHICH NOTHING HAD EVER MEASURED.
 *
 * Every probe in this file already SAW them. They are closed `<dialog>`s that
 * sit in the DOM from first paint, each with its own `h2`, its own paragraphs
 * and its own links, and half the visibility rules in `installVisible` plus
 * the whole of `auditProbe`'s `strict` flag exist because of the trouble that
 * caused: `[data-welcome-screen] h2` resolves to three nodes, two of them
 * theirs, and `[data-welcome-screen] a[href]` to three anchors, one of them
 * theirs. Seen and correctly skipped is not the same as audited. What is
 * INSIDE them had never been contrast-checked in either theme, and the
 * controls that open and close them had never been hit-tested — the PR #92
 * shape exactly, a control that renders perfectly and cannot be clicked.
 *
 * It is also the screen's most load-bearing copy. The privacy popup is where
 * the address claim is actually made — "used once", "not retained" (Q1.8,
 * D-17) — and the participation popup is where both walls are stated (D-11).
 * The cards outside them say far less. Unreadable here is worse than
 * unreadable anywhere else on this page.
 *
 * 🔴 `dialog[open]` is the scope, deliberately NOT a `data-*` hook. Exactly
 * one popup is modal at a time, so the selector means "the popup the reader is
 * looking at" without this file having to know which one that is, and the walk
 * asserts that `open === 1` before it measures anything — if that ever stops
 * being true the scope is ambiguous and every item below is measuring an
 * arbitrary popup. A closed `<dialog>` has no box at all, so all nine resolve
 * to nothing when none is open, which is why they can be this short.
 *
 * Verified live at 1440 AND 390, light AND dark, in BOTH popups: every
 * selector resolves to exactly ONE VISIBLE element holding the text its label
 * names. `strict` is on, so a future layout that breaks that goes red rather
 * than quietly measuring the wrong node.
 */
const DIALOG_ITEMS = [
  { sel: 'dialog[open] p:first-of-type', what: 'the eyebrow' },
  { sel: 'dialog[open] h2', what: 'the title' },
  { sel: 'dialog[open] h2 + p', what: 'the lead' },
  // One point, not four: they are one `map` over one `li` class, so the fourth
  // cannot differ from the first in anything this probe can measure. The text
  // is printed, so a reader can see WHICH claim was measured.
  { sel: 'dialog[open] li:first-of-type', what: 'the first point' },
  { sel: 'dialog[open] li:first-of-type svg', what: "the first point's check", icon: true },
  { sel: 'dialog[open] ul + div button', what: 'the "Got it" button' },
  // 🔴 Only the participation popup has an action. A SKIP on the privacy popup
  // is the correct reading of a popup that offers no destination, not a gap.
  { sel: 'dialog[open] ul + div a[href]', what: 'the action button' },
  { sel: 'dialog[open] button[aria-label="Close"] svg', what: "the close button's ×", icon: true },
]

/** The controls inside an open popup. The action button skips where there is none. */
const DIALOG_HITS = [
  { sel: 'dialog[open] button[aria-label="Close"]', label: 'the close button' },
  { sel: 'dialog[open] ul + div button', label: 'the "Got it" button' },
  { sel: 'dialog[open] ul + div a[href]', label: 'the action button' },
]

/**
 * 🔴 KEYED, not numbered (2026-12-04), and the bug that forced it is the whole
 * argument for the change. These were `{ n: 2 }` and `{ n: 3 }` against
 * `section:nth-of-type(n)`. Version 2 made the first item a `<button>`, so the
 * two `<section>`s became nth-of-type 1 and 2, and every index slid one place:
 *
 *   · `n: 2` — labelled "the speak card" — opened the PRIVACY popup, measured
 *     it, and then failed it against `action: true`, reporting
 *     `"How privacy works" offers its destination`. A real failure, pointing
 *     at the wrong card, for a reason that has nothing to do with either.
 *   · `n: 3` matched nothing, so "the privacy card" printed a SKIP.
 *   · and the participation popup — the screen's ONLY route to a Connected
 *     account, and where both walls are stated (D-11) — was never opened at
 *     all. Not audited, not hit-tested, not dismissed. Zero assertions.
 *
 * The count check below PASSED throughout: two triggers, two dialogs, two
 * entries here. It is a check that the walk is big enough, never that it is
 * aimed anywhere, and on its own it is satisfied by auditing the same popup
 * twice. Keying on identity is what makes "this walk reaches every popup"
 * mean what it says.
 *
 * Which cards carry a popup: two of the three. "Explore anywhere" has none —
 * it focuses the picker instead, which `auditWelcome` asserts.
 *
 * 🔴 This list is still checked against the page rather than trusted, because a
 * list of what to audit is blind to anything added after it was written — the
 * exact shape that left `check:banners` reporting green while 43 banners went
 * unreferenced for two months. A third popup appears, the count check goes
 * red, and whoever added it is told to name it here.
 */
const INFO_CARDS = [
  { key: 'speak', what: 'the speak item', action: true },
  { key: 'privacy', what: 'the privacy item', action: false },
]
const infoTrigger = (key) => `[data-welcome-item="${key}"] button[aria-haspopup="dialog"]`

/** Everything open, and nothing left open for the next card. */
const closeAnyOpen = () => document.querySelectorAll('dialog[open]').forEach((d) => d.close())
const countOpen = () => document.querySelectorAll('dialog[open]').length

/**
 * The popups: they open, what they say is legible, their controls can be
 * clicked, and they can be dismissed by both of the two ways out.
 *
 * 🔴 A popup that cannot be dismissed is a trap, and a hit-test cannot see
 * that: it proves a click LANDS on the button, never that the button does
 * anything. So each popup is closed for real, by every way out it has, and
 * reopened in between.
 *
 * 🔴 ALL FOUR, and the note that stopped at two was wrong. It said the
 * backdrop click "is NOT asserted" because "a click on the backdrop of a modal
 * that failed to open would pass it trivially". It would not: this walk
 * asserts the popup opened before it touches anything, and a check that cannot
 * be reached cannot pass. Measured in all four cells, a click outside the
 * dialog's own rect closes it, and `elementFromPoint` there returns the
 * `<dialog>` itself — which is precisely why `e.target === e.currentTarget`
 * fires, and the only reason that handler works at all.
 *
 * Escape is the fourth. It is UA behaviour rather than ours, which is a reason
 * to expect it to pass, not a reason not to look: `dialog` has a `cancel`
 * event any component may intercept, and a popup that swallowed it would be a
 * keyboard trap no screenshot and no hit-test could see.
 */
async function auditDialogs(theme, vp, tag) {
  const { ctx, page } = await freshContext(theme, vp)
  await page.goto(`${ORIGIN}/?signedout=1`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector(WELCOME, { timeout: 25000 })
  await untilSettled(page, welcomeSig, null, 10000)
  await assertTheme(page, theme, `audit ${tag}`)

  const counts = await page.evaluate(() => ({
    triggers: document.querySelectorAll('[data-welcome-screen] button[aria-haspopup="dialog"]').length,
    dialogs: document.querySelectorAll('[data-welcome-screen] dialog').length,
  }))
  aCheck(
    `dialogs ${tag} · this walk reaches every popup on the screen`,
    counts.triggers === INFO_CARDS.length && counts.dialogs === INFO_CARDS.length,
    `${counts.triggers} trigger(s) and ${counts.dialogs} <dialog>(s) are on the screen; this walk names ` +
      `${INFO_CARDS.length}. A popup nobody opens is a popup nobody measures — add it to INFO_CARDS.`,
  )

  // 🔴 The triggers are hit-tested BEFORE anything clicks one, for the reason
  // on `auditWelcome`'s first hit group: make the trigger unclickable and the
  // click below times out, so the assertion that exists for that bug never
  // runs. They are also the smallest controls on this screen — 12px underlined
  // text — which is where a stray overlay shows up first.
  const triggerHits = await page.evaluate(auditHit, {
    sels: INFO_CARDS.map((c) => ({ sel: infoTrigger(c.key), label: `${c.what}'s popup trigger` })),
  })
  for (const h of triggerHits) {
    if (!h.found) { aSkip(`hit ${tag} · ${h.label}`, hitSkip(h)); continue }
    aCheck(`hit ${tag} · ${h.label} (${h.size})${hitWhich(h)}`, h.ok, hitDetail(h))
  }

  for (const card of INFO_CARDS) {
    await guarded(`the ${card.what} popup ${tag}`, async () => {
      const trigger = page.locator(infoTrigger(card.key))
      if ((await trigger.count()) === 0) {
        aSkip(`dialogs ${tag} · ${card.what}`, `no trigger matched ${infoTrigger(card.key)}`)
        return
      }
      // The trigger's own words, so the label is the page's and not this file's.
      const label = (await trigger.first().innerText()).replace(/\s+/g, ' ').trim()

      await trigger.first().click()
      const opened = await page
        .waitForSelector('dialog[open]', { timeout: 10000 })
        .then(() => true)
        .catch(() => false)
      const open = await page.evaluate(countOpen)
      aCheck(
        `dialogs ${tag} · "${label}" opens exactly one popup`,
        opened && open === 1,
        `${open} <dialog>(s) reported open ${opened ? 'after the click' : 'and none appeared within 10s of the click'}`,
      )
      if (!opened || open !== 1) {
        await page.evaluate(closeAnyOpen)
        return
      }
      await untilSettled(page, dialogSig, null, 3000)

      // Its own title, which is what the popup calls itself.
      const name = await page.evaluate(
        () => document.querySelector('dialog[open] h2')?.textContent?.replace(/\s+/g, ' ').trim() ?? '(untitled)',
      )

      // 🔴 ASSERTED, so that the two SKIPs below are not the only record of it.
      // One popup has an action button and one does not, and a SKIP on a
      // missing element is the same line whether that is the design or a
      // regression — which is this file's own complaint about a green total
      // carrying thirty skips. The participation popup is the screen's one
      // route to a Connected account; if its button goes, something has to go
      // red rather than quietly become a skip that reads like the other one.
      const actions = await page.evaluate(() => document.querySelectorAll('dialog[open] ul + div a[href]').length)
      aCheck(
        `dialogs ${tag} · "${name}" ${card.action ? 'offers its destination' : 'offers no destination, by design'}`,
        (actions > 0) === card.action,
        card.action
          ? 'no action button in the one popup that is the route to a Connected account'
          : `${actions} action button(s) in a popup that is meant to offer none — it now sends the reader somewhere`,
      )

      const items = await page.evaluate(auditProbe, { items: DIALOG_ITEMS, big: true, strict: true })
      for (const r of items) {
        if (!r.found) {
          aSkip(
            `contrast ${tag} · "${name}" · ${r.what}`,
            `no visible element matched ${r.sel}` +
              (r.matched ? ` (${r.matched} hidden match${r.matched === 1 ? '' : 'es'})` : ''),
          )
          continue
        }
        if (r.ambiguous) {
          aCheck(
            `contrast ${tag} · "${name}" · ${r.what} — selector is ambiguous`,
            false,
            `${r.sel} resolves to ${r.ambiguous} VISIBLE elements; it must resolve to 1. ` +
              'Narrow it, or give the element its own data-* hook.',
          )
          continue
        }
        aCheck(
          `contrast ${tag} · "${name}" · ${r.what} — ${r.ratio}:1 (needs ${r.need}) ${r.size}px${r.big ? ' large' : ''}`,
          r.ratio >= r.need,
          `computed "${r.raw}" over its composited backdrop · "${r.text}"`,
        )
      }

      const hits = await page.evaluate(auditHit, { sels: DIALOG_HITS })
      for (const h of hits) {
        if (!h.found) { aSkip(`hit ${tag} · "${name}" · ${h.label}`, hitSkip(h)); continue }
        aCheck(`hit ${tag} · "${name}" · ${h.label} (${h.size})${hitWhich(h)}`, h.ok, hitDetail(h))
      }

      // ── Both ways out, clicked for real ──
      await page.locator('dialog[open] button[aria-label="Close"]').click()
      await until(page, noneOpen, null, 3000)
      const afterX = await page.evaluate(countOpen)
      aCheck(
        `dialogs ${tag} · "${name}" · the × dismisses it`,
        afterX === 0,
        'the × was clicked and a <dialog> is still open — the control is reachable but does nothing',
      )
      // 🔴 Force it shut rather than let one failure hide the next: a popup
      // still open here would block the reopen, and "Got it" would be reported
      // broken on no evidence at all.
      if (afterX !== 0) await page.evaluate(closeAnyOpen)

      const reopen = async () => {
        await trigger.first().click()
        await page.waitForSelector('dialog[open]', { timeout: 10000 })
        await untilSettled(page, dialogSig, null, 3000)
      }

      await reopen()
      await page.locator('dialog[open] ul + div button').click()
      await until(page, noneOpen, null, 3000)
      const afterGotIt = await page.evaluate(countOpen)
      aCheck(
        `dialogs ${tag} · "${name}" · "Got it" dismisses it`,
        afterGotIt === 0,
        'the button was clicked and a <dialog> is still open — the control is reachable but does nothing',
      )
      if (afterGotIt !== 0) await page.evaluate(closeAnyOpen)

      // 🔴 A point inside the viewport and OUTSIDE the dialog's own rect. Half
      // way to its top-left corner is backdrop by construction, and clamped
      // off the very edge so the click lands on the page rather than the
      // window chrome.
      await reopen()
      const spot = await page.evaluate(() => {
        const r = document.querySelector('dialog[open]').getBoundingClientRect()
        return { x: Math.max(4, Math.round(r.left / 2)), y: Math.max(4, Math.round(r.top / 2)) }
      })
      await page.mouse.click(spot.x, spot.y)
      await until(page, noneOpen, null, 3000)
      const afterBackdrop = await page.evaluate(countOpen)
      aCheck(
        `dialogs ${tag} · "${name}" · a click on the backdrop dismisses it`,
        afterBackdrop === 0,
        `clicked ${spot.x},${spot.y}, outside the dialog's rect, and it is still open — ` +
          'the onClick target test no longer matches, so the only way out is a button',
      )
      if (afterBackdrop !== 0) await page.evaluate(closeAnyOpen)

      await reopen()
      await page.keyboard.press('Escape')
      await until(page, noneOpen, null, 3000)
      const afterEscape = await page.evaluate(countOpen)
      aCheck(
        `dialogs ${tag} · "${name}" · Escape dismisses it`,
        afterEscape === 0,
        'Escape left it open — something is intercepting the dialog cancel event, which is a keyboard trap',
      )
      await page.evaluate(closeAnyOpen)
    })
  }

  await ctx.close()
}

/**
 * The place on screen: the strip, the notice on each surface, and the honest
 * conversations state. Signed out, so the notice reason is `signed-out`.
 */
async function auditPlace(theme, vp, tag) {
  const { ctx, page } = await freshContext(theme, vp)
  await page.goto(`${ORIGIN}/?signedout=1`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector(WELCOME, { timeout: 25000 })
  await untilSettled(page, welcomeSig, null, 10000)
  await typeInto(page, HERO_PICKER, PLACE_QUERY)
  await page.locator(`${HERO_PICKER} [role="option"]`).first().click()
  if ((await settle(page)) !== 'shell') throw new Error(`audit ${tag}: the place never resolved`)
  await untilSettled(page, panelSig, PANEL, 10000)
  await assertTheme(page, theme, `audit place ${tag}`)

  await goToView(page, 'explore')
  const explore = await page.evaluate(auditProbe, {
    items: [
      { sel: `${STRIP} [aria-live] strong`, what: "the strip's place name" },
      { sel: LEAVE, what: "the strip's leave control" },
      { sel: `${STRIP} button[aria-expanded]`, what: "the strip's change control" },
      { sel: `${STRIP} svg`, what: "the strip's pin", icon: true },
      { sel: '[data-read-only-notice] p', what: 'the read-only notice (explore)' },
      { sel: '[data-read-only-notice] svg', what: "the notice's eye icon", icon: true },
    ],
    big: true,
  })
  for (const r of explore) {
    if (!r.found) { aSkip(`contrast ${tag} · ${r.what}`, `no visible element matched ${r.sel}`); continue }
    aCheck(`contrast ${tag} · ${r.what} — ${r.ratio}:1 (needs ${r.need})`, r.ratio >= r.need, `"${r.raw}" · "${r.text}"`)
  }

  const hits = await page.evaluate(auditHit, {
    sels: [
      { sel: `${STRIP} button[aria-expanded]`, label: "the strip's Change control" },
      { sel: LEAVE, label: "the strip's leave control" },
      { sel: '[data-read-only-notice] a, [data-read-only-notice] button', label: "the notice's own control (signed-out)" },
    ],
  })
  for (const h of hits) {
    if (!h.found) { aSkip(`hit ${tag} · ${h.label}`, hitSkip(h)); continue }
    aCheck(`hit ${tag} · ${h.label} (${h.size})${hitWhich(h)}`, h.ok, hitDetail(h))
  }

  // ── The compact picker ──
  // 🔴 It is the SAME component as the hero one, so a layering bug here is its
  // own — and until now the only thing measured on it was one hit-test on its
  // input. It is the only way to change place at every breakpoint and on every
  // tab, and the rest of it was as unmeasured as the popups were.
  await page.locator(`[data-place-change]:visible`).first().click()
  await until(page, pickerReady, COMPACT_PICKER, 10000)
  await guarded(`the compact picker group ${tag}`, async () => {
    await auditHelpLine(page, COMPACT_PICKER, 'the compact picker’s', tag)

    const closed = await page.evaluate(auditProbe, { items: COMPACT_CLOSED_ITEMS, big: true, strict: true })
    for (const r of closed) {
      if (!r.found) { aSkip(`contrast ${tag} · ${r.what}`, `no visible element matched ${r.sel}`); continue }
      if (r.ambiguous) {
        aCheck(
          `contrast ${tag} · ${r.what} — selector is ambiguous`,
          false,
          `${r.sel} resolves to ${r.ambiguous} VISIBLE elements; it must resolve to 1. ` +
            'The search pin is measured with the list CLOSED for exactly this reason.',
        )
        continue
      }
      aCheck(
        `contrast ${tag} · ${r.what} — ${r.ratio}:1 (needs ${r.need})`,
        r.ratio >= r.need,
        `"${r.raw}" · "${r.text}"`,
      )
    }

    const compactHit = await page.evaluate(auditHit, {
      sels: [
        { sel: `${COMPACT_PICKER} input[role="combobox"]`, label: "the strip's compact picker input" },
        { sel: `${COMPACT_PICKER} button`, label: "the compact picker's Cancel" },
      ],
    })
    for (const h of compactHit) {
      if (!h.found) { aSkip(`hit ${tag} · ${h.label}`, hitSkip(h)); continue }
      aCheck(`hit ${tag} · ${h.label} (${h.size})${hitWhich(h)}`, h.ok, hitDetail(h))
    }

    // Its own list, which is a different container from the hero one: the rows
    // sit on the strip's white card rather than inside the welcome screen's.
    await typeInto(page, COMPACT_PICKER, PLACE_QUERY)
    const open = await page.evaluate(auditProbe, {
      items: [
        { sel: `${COMPACT_PICKER} [role="option"]`, what: "the compact picker's option row" },
        { sel: `${COMPACT_PICKER} [role="option"] svg`, what: "the compact picker's option pin", icon: true },
      ],
      big: true,
    })
    for (const r of open) {
      if (!r.found) { aSkip(`contrast ${tag} · ${r.what}`, `no visible element matched ${r.sel}`); continue }
      aCheck(`contrast ${tag} · ${r.what} — ${r.ratio}:1 (needs ${r.need})`, r.ratio >= r.need, `"${r.raw}" · "${r.text}"`)
    }
    const rowHit = await page.evaluate(auditHit, {
      sels: [{ sel: `${COMPACT_PICKER} [role="option"]`, label: "the compact picker's first option row" }],
    })
    for (const h of rowHit) {
      if (!h.found) { aSkip(`hit ${tag} · ${h.label}`, hitSkip(h)); continue }
      aCheck(`hit ${tag} · ${h.label} (${h.size})${hitWhich(h)}`, h.ok, hitDetail(h))
    }

    // 🔴 Nothing is CLICKED in that list. A row click navigates, and this walk
    // has four more things to measure on the page it is standing on.
    await typeInto(page, COMPACT_PICKER, NO_MATCH, { expectOptions: false })
    await page.waitForSelector(PROBLEM, { timeout: 15000 })
    const honest = await page.evaluate(auditProbe, {
      items: [{ sel: PROBLEM, what: "the compact picker's \"nothing matched\" line" }],
      big: true,
    })
    for (const r of honest) {
      if (!r.found) { aSkip(`contrast ${tag} · ${r.what}`, 'not rendered'); continue }
      aCheck(`contrast ${tag} · ${r.what} — ${r.ratio}:1 (needs ${r.need})`, r.ratio >= r.need, `"${r.raw}" · "${r.text}"`)
    }
  })
  await page.keyboard.press('Escape')
  await page.locator(`[data-place-change]:visible`).first().click()
  await until(page, pickerReady, COMPACT_PICKER, 10000)

  // The honest conversations state.
  await goToView(page, 'conversations')
  const convo = await page.evaluate(auditProbe, {
    items: [
      { sel: `${FEED_PANEL} h3`, what: 'the honest conversations heading' },
      { sel: `${FEED_PANEL} h3 + p`, what: 'the honest conversations body' },
    ],
    big: true,
  })
  for (const r of convo) {
    if (!r.found) { aSkip(`contrast ${tag} · ${r.what}`, `no visible element matched ${r.sel}`); continue }
    aCheck(`contrast ${tag} · ${r.what} — ${r.ratio}:1 (needs ${r.need})`, r.ratio >= r.need, `"${r.raw}" · "${r.text}"`)
  }

  await ctx.close()
}

/**
 * 🔴 The notice renders a DIFFERENT control per reason, so the hit-test has to
 * run per reason and not once. `other-place` and `no-slice` are only reachable
 * with a session, so they get their own walk.
 */
async function auditMemberNotices(theme, vp, tag) {
  const { ctx, page } = await freshContext(theme, vp)
  // 🔴 Only the AUDIT stubs the officials, and only here — `walkMember` shoots
  // the real roster, because a screenshot of a fixture is a screenshot of a
  // fixture. See the note on `stubPlaceLegs`.
  await stubOfficials(page)
  await page.addInitScript(() => { try { localStorage.setItem('cs_active_tab', 'city') } catch { /* guarded */ } })
  await page.goto(`${ORIGIN}/?dev=1&place=bloomington`, { waitUntil: 'domcontentloaded' })
  // The same wait, for the same reason — see `walkMember`. This one is why the
  // audit pass hung too, so fixing only the other would have moved the hang
  // rather than removed it.
  await page.waitForSelector(`${CHANGE}:visible`, { timeout: 25000 })
  await untilSettled(page, quietSig, null, 12000)
  await assertTheme(page, theme, `audit member ${tag}`)

  // The four roster positions. Each is read here and asserted at the end of
  // this walk, for presence AND for whose roster it is — see `taggedRoster`.
  const own = await page.evaluate(auditRoster)

  await page.locator(`[data-place-change]:visible`).first().click()
  await until(page, pickerReady, COMPACT_PICKER, 10000)
  await typeInto(page, COMPACT_PICKER, PLACE_QUERY)
  await page.locator(`${COMPACT_PICKER} [role="option"]`).first().click()
  await until(page, (s) => document.querySelector(s)?.getAttribute('data-place-strip') === 'visiting', STRIP, 15000)
  await goToView(page, 'explore')

  const visitedCity = await page.evaluate(auditRoster)
  const notice = await page.evaluate(auditProbe, {
    items: [{ sel: '[data-read-only-notice] p', what: 'the other-place notice' }],
    big: true,
  })
  for (const r of notice) {
    if (!r.found) { aSkip(`contrast ${tag} · ${r.what}`, 'not rendered'); continue }
    aCheck(`contrast ${tag} · ${r.what} — ${r.ratio}:1 (needs ${r.need})`, r.ratio >= r.need, `"${r.raw}" · "${r.text}"`)
  }
  const hit = await page.evaluate(auditHit, {
    sels: [{ sel: '[data-read-only-notice] button, [data-read-only-notice] a', label: "the other-place notice's way out" }],
  })
  for (const h of hit) {
    if (!h.found) { aSkip(`hit ${tag} · ${h.label}`, hitSkip(h)); continue }
    aCheck(`hit ${tag} · ${h.label} (${h.size})${hitWhich(h)}`, h.ok, hitDetail(h))
  }

  /**
   * 🔴 The roster read is DESKTOP ONLY, and says so rather than reporting an
   * absence. Below `md` the right column is hidden and `SidebarMobile` takes
   * over as a COLLAPSED disclosure, so the officials are on the page and not in
   * `innerText` — printing "(no roster widget)" for that would read as a
   * finding about the officials when it is a fact about a closed `<details>`.
   */
  if (vp.width < 768) {
    aSkip(`officials ${tag}`, 'below md the roster lives inside the COLLAPSED SidebarMobile disclosure — read it at 1440')
  }

  // Federal, at the same place, then back to the member's own spaces.
  const fedSel = vp.width >= 1024 ? `${RAIL_SEL} [data-nav-tab="federal"]` : `${TABBAR_SEL} [data-slice-tab="federal"]`
  await page.locator(fedSel).first().click()
  // No attribute of this tab says "the roster below me has caught up", so the
  // condition is the generic one: the page stopped changing. Deliberately NOT
  // "the roster is present" — that is what the assertions below decide, and
  // waiting for it would make them unfalsifiable.
  await untilSettled(page, quietSig, null, 8000)
  const visitedFederal = await page.evaluate(auditRoster)
  await page.locator(LEAVE).first().click()
  // Leaving is done when the strip stops saying "visiting"; then let the
  // re-render finish before the roster is read.
  await until(page, (s) => document.querySelector(s)?.getAttribute('data-place-strip') !== 'visiting', STRIP, 15000)
  await untilSettled(page, quietSig, null, 8000)
  const backHome = await page.evaluate(auditRoster)

  /**
   * 🔴 PRESENCE is asserted even though the NAMES cannot be. "Printed, never
   * asserted" was right about the content and wrong about the widget: no
   * script can tell one real person's name from another's, but every script
   * can tell whether the roster rendered at all — and without this, deleting
   * the widget printed "(no roster widget)" four times inside a run that still
   * summarised as 0 FAIL. That is the #133 mount-deletion shape exactly, which
   * is the reason `Guards (browser)` is required in the first place.
   */
  if (vp.width >= 768) {
    rosters.push({ tag, own, visitedCity, visitedFederal, backHome })
    for (const [where, r, geo] of [
      ['on their own spaces', own, HOME_GEOID],
      ['visiting Asheville · City', visitedCity, VISITED_GEOID],
      ['visiting Asheville · Federal', visitedFederal, VISITED_GEOID],
      ['back on their own spaces', backHome, HOME_GEOID],
    ]) {
      aCheck(
        `officials ${tag} · the roster renders ${where}`,
        r.present,
        'no "Representing This Community" widget on the page — the names below it are not a weaker ' +
          'check than this one, they are a check of nothing',
      )
      /**
       * 🔴 WHOSE roster, not merely a roster. Presence alone passes on a widget
       * that renders the previous place's officials forever, which is the bug
       * a reader of the printed names was being asked to catch by eye. The
       * stub tags every name with the geoid it was asked for, so the two
       * questions separate: one red line means the widget is gone, the other
       * means it is showing the wrong place.
       */
      if (!r.present) {
        aSkip(`officials ${tag} · whose roster it is ${where}`, 'no roster widget to read')
        continue
      }
      aCheck(
        `officials ${tag} · it is GEOID-${geo}'s roster ${where}`,
        r.text.includes(`GEOID-${geo}`),
        `the roster names no GEOID-${geo} — it reads "${r.text.slice(0, 160)}". The walk is at the ` +
          'wrong place, or the widget kept the roster it had before the place changed',
      )
    }
  }

  await ctx.close()
}

/**
 * 🔴 Step 3: nothing on the welcome screen or in the picker may animate under
 * `prefers-reduced-motion: reduce`.
 *
 * `motion` at this version does not DECLARE `useReducedMotion` in its types, so
 * a guarded entrance would not typecheck — `SeedInvitationModule` records that
 * finding and chose no animation at all, and `PlacePicker` made the same call.
 * So the guard here is CSS: everything that moves is behind Tailwind's
 * `motion-safe:`, which compiles to `@media (prefers-reduced-motion: no-preference)`.
 */
async function auditReducedMotion(theme, vp, tag) {
  const { ctx, page } = await freshContext(theme, vp, { reducedMotion: true })
  await page.goto(`${ORIGIN}/?signedout=1`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector(WELCOME, { timeout: 25000 })
  await untilSettled(page, welcomeSig, null, 10000)
  await typeInto(page, HERO_PICKER, PLACE_QUERY)
  const m = await page.evaluate(auditMotion)
  aCheck(`reduced-motion ${tag} · the page SEES the preference`, m.matched,
    'matchMedia did not match — the rest of this group would be vacuous')
  if (!m.matched) {
    aSkip(`reduced-motion ${tag} · nothing animates`, 'the preference never reached the page')
  } else {
    aCheck(`reduced-motion ${tag} · no running animation on the welcome screen or the picker`,
      m.running.length === 0, `running: ${m.running.join(', ')}`)
    aCheck(`reduced-motion ${tag} · no element under them declares a non-zero transition or animation`,
      m.moving.length === 0, `still moving: ${m.moving.join(', ')}`)
  }
  await ctx.close()
}

async function runAudit() {
  console.log('── AUDIT: CONTRAST THROUGH A CANVAS, HIT-TESTS, REDUCED MOTION ──\n')
  for (const theme of THEMES) {
    for (const vp of VIEWPORTS) {
      const tag = `${theme}-${vp.width}`
      console.log(`── ${theme.toUpperCase()} · ${vp.width} ${'─'.repeat(40)}`)
      // Every walk is guarded for the reason on `guarded`: a group that cannot
      // run has to produce a FAIL line naming itself, not a stack trace that
      // takes the other three walks with it.
      await guarded(`the welcome walk ${tag}`, () => auditWelcome(theme, vp, tag))
      // 🔴 Its own walk, and its own context, rather than a group inside
      // `auditWelcome`: a modal left open swallows every click after it, so a
      // popup that failed to close would report the picker as broken too. A
      // page load is the cheap way to make one walk's failure stay there.
      await guarded(`the popup walk ${tag}`, () => auditDialogs(theme, vp, tag))
      await guarded(`the visited-place walk ${tag}`, () => auditPlace(theme, vp, tag))
      await guarded(`the member walk ${tag}`, () => auditMemberNotices(theme, vp, tag))
      await guarded(`the reduced-motion walk ${tag}`, () => auditReducedMotion(theme, vp, tag))
      console.log('')
    }
  }

  console.log('── THE FOUR ROSTER POSITIONS, AS THE STUB TAGGED THEM ───────────')
  console.log('   Every name carries the geoid it was asked for, so WHOSE roster each')
  console.log('   position shows is asserted above rather than left to a reader\'s eye.')
  console.log('   The REAL officials are in the shots run, which does not stub by-area —')
  console.log('   drop --audit-only to see them.\n')
  for (const r of rosters) {
    console.log(`  ${r.tag}`)
    console.log(`    own spaces (Bloomington, IN)  ${r.own.present ? r.own.text.slice(0, 300) : '(no roster widget)'}`)
    console.log(`    visiting Asheville · City     ${r.visitedCity.present ? r.visitedCity.text.slice(0, 300) : '(no roster widget)'}`)
    console.log(`    visiting Asheville · Federal  ${r.visitedFederal.present ? r.visitedFederal.text.slice(0, 300) : '(no roster widget)'}`)
    console.log(`    back on own spaces            ${r.backHome.present ? r.backHome.text.slice(0, 300) : '(no roster widget)'}`)
    console.log('')
  }

  console.log(`  ${auditPass} PASS, ${auditFail} FAIL, ${auditSkips.length} SKIP`)
  for (const s of auditSkips) console.log(`    SKIP ${s}`)
  console.log('')
}

// ── Run ──────────────────────────────────────────────────────────────────────

console.log(`\nshoot-welcome — ${ORIGIN} → ${OUT}/`)
if (WANT_SHOTS) {
  console.log(`six presentations x ${THEMES.length} themes x ${VIEWPORTS.length} viewports = ${6 * THEMES.length * VIEWPORTS.length} cells\n`)

  for (const theme of THEMES) {
    for (const vp of VIEWPORTS) {
      const tag = `${theme}-${vp.width}`
      console.log(`── ${theme.toUpperCase()} · ${vp.width}x${vp.height} ${'─'.repeat(34)}`)
      await walkSignedOut(theme, vp, tag)
      await walkMember(theme, vp, tag)
      console.log('')
    }
  }
}

if (WANT_AUDIT) await runAudit()

await browser.close()

// ── Summary ──────────────────────────────────────────────────────────────────

console.log('── WHAT WAS ON SCREEN ──────────────────────────────────────────')
console.log(`  ${cells.length} cells, ${written.length} images in ${OUT}/`)

if (errors.noise.length) {
  console.log(`  (noise) ${errors.noise.length} expected dev-id network errors suppressed: ${[...new Set(errors.noise.map((t) => t.slice(0, 60)))].slice(0, 3).join(' | ')}`)
}
if (errors.page.length || errors.console.length) {
  console.log(`  🔴 ${errors.page.length} uncaught page error(s), ${errors.console.length} unexpected console error(s)`)
  for (const e of [...errors.page, ...errors.console].slice(0, 8)) console.log(`      ${e.slice(0, 160)}`)
  notes.push(`🔴 ${errors.page.length + errors.console.length} page/console error(s) during the run`)
}

if (notes.length) {
  console.log('\n── MEASURED FINDINGS ───────────────────────────────────────────')
  for (const n of notes) console.log(`  ${n}`)
} else {
  console.log('\n  No measured finding: no horizontal overflow, the picker above the fold everywhere, no page errors.')
}

console.log('\n🔴 THAT IS NOT A PASS. These measurements cannot see a colour that only')
console.log('   exists in one mode, copy that overclaims, or a layout that is merely ugly.')
console.log(`   OPEN ${OUT}/ AND LOOK AT THE IMAGES — that is the task; this was its setup.\n`)

if (errors.page.length || errors.console.length || auditFail > 0) process.exit(1)
