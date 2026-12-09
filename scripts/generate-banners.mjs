#!/usr/bin/env node
/**
 * Generates src/lib/banners.generated.ts — every shared-library banner we display, with
 * its attribution, keyed the way Civic Spaces can actually look it up.
 *
 * 🔴 CREDITS COME FROM Essentials' /banners.json. NEVER PARSE THE REGISTRY COMMENTS.
 * An earlier version of this script read the `title | author | license` prose block in
 * buildingImages.js. It was wrong four times in ways that looked fine — most sharply, it
 * published Portland, ME under Portland, OR's photographer, because both entries are
 * keyed `portland` in that file and only the FILENAME separates them. Essentials now
 * publishes the same data as JSON, keyed by bucket path, CI-guarded against going stale
 * (docs/shared-banner-assets.md §5). Join on `path`. Never on a name.
 *
 * 🔴 `license_note` IS OVERLOADED, and exactly one of its shapes belongs in the credit.
 * This used to read "license_note IS NOT PART OF THE CREDIT", and that blanket rule was
 * wrong in one place. Measured across all 463 credited assets, 2026-12-08:
 *
 *     (…)              192   crop geometry or provenance — "(anchor 1.0)", "(own work, 2014)"
 *     […]                6   a MODIFICATION we made — "[brightened]"
 *     bare code          1   part of the LICENCE NAME — states/WI.jpg, "US"
 *     prose fragment     4   artefacts of Essentials' own comment parser
 *
 * Only the third goes in. `CC BY-SA 3.0 US` is a distinct jurisdiction-ported licence,
 * not a note about `CC BY-SA 3.0`, so dropping it states a licence the licensor never
 * granted under. Verified at the source: File:Milwaukee pano west day.jpg is
 * `cc-by-sa-3.0-us`, while other Dori panoramas of the same city are plain 3.0 — the
 * port is per FILE, so it can never be inferred from the photographer.
 *
 * Stripping the other shapes out of the credit STRING remains right, and is why this
 * split exists: our first hand-built table appended "brightened" to four state credits,
 * where it reads as part of the licensor's terms. That was ours to stop.
 *
 * 🔴 AN UNRECOGNISED SHAPE THROWS rather than being dropped. Dropping by default is what
 * put a wrong licence in front of members for however long WI has been live: a silent
 * default cannot tell "not licence text" from "licence text I don't recognise". A new
 * shape must fail this run and be classified on purpose.
 *
 * The geoid join still needs the registry, but only its STRUCTURED parts — the
 * CURATED_LOCAL / CURATED_COUNTY object literals, which are code, not prose. Essentials'
 * own browse_label appears both there and in coverage.json, so place -> geoid is exact.
 *
 *   node scripts/generate-banners.mjs [--registry <buildingImages.js>] [--banners <url|path>]
 *
 * Stale is safe: Essentials never repurposes a slug, so an out-of-date table under-covers
 * (those slices fall through to the Wikipedia path) and can never name the wrong place.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'

const arg = (flag, fallback) => {
  const i = process.argv.indexOf(flag)
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback
}

const REGISTRY = arg('--registry', 'C:/Transparent Motivations/essentials/src/lib/buildingImages.js')
const BANNERS = arg('--banners', 'https://essentials.empowered.vote/banners.json')
const COVERAGE = arg('--coverage', 'https://essentials.empowered.vote/coverage.json')
const OUT = 'src/lib/banners.generated.ts'

async function loadJson(where, label) {
  if (!/^https?:/.test(where)) return JSON.parse(readFileSync(where, 'utf8'))
  const res = await fetch(where)
  const text = await res.text()
  if (!res.ok || text.trimStart().startsWith('<')) {
    // A SPA origin answers an unknown path with index.html, not a 404 — so a missing
    // export arrives as HTML with status 200. Say so plainly instead of dying in a parser.
    throw new Error(
      `${label} is not published yet at ${where} (got ${res.status} ${text.trimStart().slice(0, 14)}…). ` +
        `Pass --${label} with a local path, e.g. <essentials>/public/${label}.json`
    )
  }
  return JSON.parse(text)
}

const banners = await loadJson(BANNERS, 'banners')
const cov = await loadJson(COVERAGE, 'coverage')

if (banners.unmatched_credits?.length) {
  // Essentials asks to hear about this: a credit that matches no shipping asset is their
  // bug, and it means some asset may be quietly uncredited.
  console.warn(`⚠ banners.json reports ${banners.unmatched_credits.length} unmatched_credits — tell the Essentials team.`)
}

const BASE = (banners.bucket_base || '').replace(/\/$/, '')
const byPath = new Map(banners.assets.map((a) => [a.path, a]))
const uncredited = new Set((banners.uncredited || []).map((u) => u.path))

// Order matters: MODIFICATION must be tested before BRACKETED, which also matches '['.
const LICENCE_PORT = /^[A-Z]{2,3}$/ // 'US' — a jurisdiction port, part of the licence NAME
const MODIFICATION = /^\[.*\]$/ //     '[brightened]' — an edit WE made
const BRACKETED = /^[([]/ //           '(anchor 1.0)', and '(own work,' truncated upstream
const WINDOW_PROSE = /^Full-width\b/ // 'Full-width window of the 2408x932 original…'

/**
 * The licence we publish, which is `license` plus a jurisdiction port when there is one.
 * See the `license_note` block in this file's header for the four shapes and the counts.
 */
function licenseOf(a) {
  const note = (a.license_note || '').trim()
  if (!note) return a.license

  // Part of the licence name. This is the only shape that belongs in the credit.
  if (LICENCE_PORT.test(note)) return `${a.license} ${note}`

  // A modification we made. Dropped — but kept in its OWN branch rather than folded in
  // with crop geometry, because it is an open question and not a settled one: CC BY and
  // CC BY-SA ask that modifications be indicated, and today we indicate nothing. Six
  // assets are affected. Whoever decides that should change this line, not discover it.
  if (MODIFICATION.test(note)) return a.license

  // Essentials' crop geometry or provenance, whole or truncated by their comment parser.
  if (BRACKETED.test(note) || WINDOW_PROSE.test(note)) return a.license

  throw new Error(
    `license_note shape not recognised for ${a.path}: ${JSON.stringify(note)}\n` +
      '  Classify it deliberately instead of letting it be dropped. A bare jurisdiction\n' +
      '  code ("US") is part of the licence NAME and must be appended; crop geometry and\n' +
      '  provenance must not be. See the license_note block at the top of this script.'
  )
}

const creditOf = (a) => `${a.author}, ${licenseOf(a)}, via Wikimedia Commons`

// `licenseOf` only ever runs for assets we actually emit, so a new shape on a published
// asset we do not yet reference would wait, unseen, until someone wired that place up and
// got an unexplained throw. Sweep the whole catalog here and say so now. Non-fatal on
// purpose: an asset we do not display is not a reason to block a regeneration.
{
  const unknown = []
  for (const a of banners.assets) {
    if (!a.license_note) continue
    try {
      licenseOf(a)
    } catch {
      unknown.push(`${a.path} -> ${JSON.stringify(a.license_note)}`)
    }
  }
  if (unknown.length) {
    console.warn(`⚠ ${unknown.length} published asset(s) carry an unclassified license_note:`)
    for (const u of unknown) console.warn(`    ${u}`)
    console.warn('  Harmless until one is displayed, then it throws. Classify them in licenseOf().')
  }
}
const urlOf = (p) => `${BASE}/${p}`

/* ---- place -> asset path, from the registry's structured tables ---- */
const src = readFileSync(REGISTRY, 'utf8')
const localBody = src.slice(src.indexOf('const CURATED_LOCAL = {'), src.indexOf('\nconst CURATED_COUNTY'))

// Each entry is bounded by the NEXT entry. A fixed-width window overruns into following
// entries and, because a later match overwrites an earlier one, silently gives a place
// its neighbour's image.
//
// Each value is { src, focus }. `focus` is the CSS object-position Essentials stores per
// banner: where the desktop band sits inside the 1700x540 asset (0% = top, 100% = bottom).
// 🔴 IT IS PART OF THE CROP, NOT DECORATION. Essentials' registry says so in capitals: "THE
// `focus` MUST BE COPIED, NOT JUST THE `src`", because a table that carries the filename and
// drops the focus silently re-centres every banner an operator cropped. Indio's band sits at
// '50% 0%' to keep the word "Indio" on the sign; centred, it is mostly sky.
const byName = new Map()

// Same rule as Essentials' SectionBanner resolveImageFocus: two space-separated tokens, each
// a percentage, a px length, or a keyword. A bad value FAILS the run rather than being
// dropped -- dropping it is the silent re-centre this field exists to prevent.
const FOCUS_TOKEN = /^(-?\d+(\.\d+)?(%|px)|left|right|top|bottom|center)$/
function fieldsOf(body) {
  const st = body.match(/state:\s*'([A-Z]{2})'/)
  const sr = body.match(/src:\s*'([^']+)'/)
  const fo = body.match(/focus:\s*'([^']+)'/)
  let focus = null
  if (fo) {
    const parts = fo[1].trim().split(/\s+/)
    if (parts.length !== 2 || !parts.every((p) => FOCUS_TOKEN.test(p))) {
      throw new Error(`registry focus "${fo[1]}" is not a valid object-position -- fix it in Essentials`)
    }
    focus = parts.join(' ')
  }
  return { state: st ? st[1] : null, src: sr ? sr[1] : null, focus }
}

const keyRe = /^ {2}(?:'([^']+)'|([a-z0-9-]+)):\s*(\[|\{)/gm
const starts = []
let m
while ((m = keyRe.exec(localBody))) starts.push({ name: m[1] || m[2], index: m.index })
for (let i = 0; i < starts.length; i++) {
  const entry = localBody.slice(starts[i].index, i + 1 < starts.length ? starts[i + 1].index : localBody.length)
  // One {...} per variant (an array entry holds one per state). Every field is read out of
  // its OWN object, so a focus can never be paired with a neighbouring variant's src.
  for (const obj of entry.matchAll(/\{([^{}]*)\}/g)) {
    const f = fieldsOf(obj[1])
    if (f.state && f.src) byName.set(starts[i].name.toLowerCase().trim() + '|' + f.state, { src: f.src, focus: f.focus })
  }
}

// ⚠ The old pattern here required `src` to follow `state` directly, so any county entry
// carrying a focus ('06087' Santa Cruz County, '50% 30%') silently fell out of this map.
const countyBody = src.slice(src.indexOf('const CURATED_COUNTY = {'))
const countyByGeoid = new Map()
for (const c of countyBody.matchAll(/'(\d{5})':\s*\{([^{}]*)\}/g)) {
  const f = fieldsOf(c[2])
  if (f.src) countyByGeoid.set(c[1], { src: f.src, focus: f.focus })
}

/* ---- build the tables ---- */
const places = new Map()
const skipped = { noBanner: [], uncredited: [], unknown: [] }

// `entry` is a { src, focus } from the registry maps above, or undefined.
function add(geoids, entry, label) {
  if (!entry?.src) return 'noBanner'
  const path = entry.src.replace(BASE + '/', '')
  if (uncredited.has(path)) return 'uncredited'
  const asset = byPath.get(path)
  if (!asset) return 'unknown'
  for (const g of geoids) places.set(g, { url: urlOf(path), credit: creditOf(asset), focus: entry.focus, label })
  return 'ok'
}

for (const c of cov.cities || []) {
  const r = add(c.geoids || [], byName.get((c.label || '').toLowerCase().trim() + '|' + c.state), `${c.label}, ${c.state}`)
  if (r !== 'ok') skipped[r].push(`${c.label}, ${c.state}`)
}

for (const c of cov.counties || []) {
  let entry = null
  for (const g of c.geoids || []) if (countyByGeoid.has(g)) entry = countyByGeoid.get(g)
  if (!entry) entry = byName.get((c.label || '').toLowerCase().trim() + '|' + c.state)
  const r = add(c.geoids || [], entry, `${c.label}, ${c.state}`)
  if (r !== 'ok') skipped[r].push(`${c.label}, ${c.state}`)
}

// Counties Essentials curates but does NOT publish in coverage.json (Palm Beach is one),
// so they are reachable only through the registry's own geoid-keyed map.
for (const [geoid, entry] of countyByGeoid) {
  if (!places.has(geoid)) add([geoid], entry, `county ${geoid}`)
}

const states = {}
for (const a of banners.assets.filter((x) => x.kind === 'state' && x.state)) {
  states[a.state] = { url: urlOf(a.path), credit: creditOf(a) }
}

const federalAsset = banners.assets.find((a) => a.kind === 'federal')
if (!federalAsset) throw new Error('banners.json has no federal asset')

/* ---- emit ---- */
const q = (s) => JSON.stringify(s)
const lines = [
  '/**',
  ' * GENERATED FILE — DO NOT EDIT BY HAND.',
  ' *   npm run gen:banners',
  ' *',
  " * Every shared-library banner Civic Spaces displays, with its attribution, generated",
  ` * ${new Date().toISOString().slice(0, 10)} from Essentials' /banners.json (credits, joined on`,
  " * bucket PATH) and /coverage.json (geoids, joined on Essentials' own browse_label).",
  ' *',
  ' * 🔴 Attribution is a licence condition. Assets Essentials publishes with no author are',
  ' * absent by design — a banner we cannot credit is a banner we cannot show. The',
  ' * generator reports exactly which, and why, on every run.',
  ' */',
  "import type { Banner } from './banners'",
  '',
  `export const FEDERAL_BANNER: Banner = { url: ${q(urlOf(federalAsset.path))}, credit: ${q(creditOf(federalAsset))} }`,
  '',
  '/** All 50 states. Paths are whatever Essentials designates canonical, including -vN.',
  '  * DC is absent: there is no DC banner, so a DC slice falls through to Wikipedia. */',
  'export const STATE_BANNERS: Record<string, Banner> = {',
  ...Object.keys(states)
    .sort()
    .map((ab) => `  ${ab}: { url: ${q(states[ab].url)}, credit: ${q(states[ab].credit)} },`),
  '}',
  '',
  '/** Cities and counties, keyed by Census FIPS geoid — exactly what slices.geoid holds. */',
  'export const PLACE_BANNERS: Record<string, Banner> = {',
  ...[...places.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([g, v]) => `  '${g}': { url: ${q(v.url)}, credit: ${q(v.credit)}${v.focus ? `, focus: ${q(v.focus)}` : ''} }, // ${v.label}`),
  '}',
  '',
]
writeFileSync(OUT, lines.join('\n'))

console.log(`wrote ${OUT}`)
console.log(`  federal: 1   states: ${Object.keys(states).length}   places: ${places.size} geoids` +
  `   with focus: ${[...places.values()].filter((v) => v.focus).length}`)
console.log(
  `  skipped — no banner: ${skipped.noBanner.length}, uncredited by Essentials: ${skipped.uncredited.length}` +
    `, not in banners.json: ${skipped.unknown.length}`
)
if (skipped.uncredited.length) console.log('    UNCREDITED: ' + skipped.uncredited.join('; '))
if (skipped.unknown.length) console.log('    NOT IN banners.json: ' + skipped.unknown.join('; '))
