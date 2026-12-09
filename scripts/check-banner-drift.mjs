#!/usr/bin/env node
/**
 * Detects drift in the shared banner library that NOTHING ELSE CAN SEE.
 *
 * 🔴 WHY THIS EXISTS. Essentials replaces a banner by swapping the bytes behind a
 * stable URL. That changes no path, no import and no type, so `tsc -b`, the Vite
 * build, a 404 check and every test in the repo stay green while the credit we
 * publish beside the image silently becomes the wrong photographer's name. Treasury
 * Tracker rendered the new Texas photograph under the old photographer's name for
 * three weeks for exactly this reason (TT-TEAM-NOTE-state-banner-staleness,
 * ESSENTIALS-TEAM-NOTE-registry-attribution-gaps, both 2026-09-10). A generation
 * date in a comment documents the risk; it does not detect it. This does.
 *
 * Attribution on a CC BY / CC BY-SA image is a licence condition, so a drifted
 * credit is a compliance problem, not a cosmetic one.
 *
 * 🔴 THERE ARE TWO KINDS OF DRIFT AND THE BYTE CHECK SEES ONLY ONE. Swapping the
 * bytes behind a path is one. The other is the catalog moving underneath us:
 * Essentials adds a place, or republishes a state at a versioned path, and our
 * generated table — a CACHE of their catalog — keeps serving the old set with no
 * symptom at all. The byte check cannot see it, because it only ever looks at the
 * assets we already know about; an asset we never recorded is invisible to it by
 * construction. That is how this repo sat 43 places behind for two months with a
 * green guard, and why a member looking at Reno got the generic fallback while a
 * credited Reno banner was published and sitting unused. `checkCatalog` below is
 * the half that looks at what Essentials offers rather than at what we already
 * took, and it is a PATH join in both directions — never a name join. See the
 * Portland ME / Portland OR note in scripts/generate-banners.mjs.
 *
 *   node scripts/check-banner-drift.mjs           check, exit 1 on drift
 *   node scripts/check-banner-drift.mjs --write    re-record after verifying credits
 *
 * NOT part of `npm run build` on purpose — it needs the network, and a flaky
 * connection must never fail a typecheck. Run it when touching lib/banners.ts, and
 * periodically regardless: drift arrives with no deploy on our side.
 */
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))
const MANIFEST = resolve(HERE, '../src/lib/banners.manifest.json')
const BASE =
  'https://kxsdzaojfaibhuzmclfq.storage.supabase.co/storage/v1/object/public/politician_photos'

const write = process.argv.includes('--write')
const rebuild = process.argv.includes('--rebuild')

/**
 * --rebuild re-derives the whole asset list from source, so banners added by
 * scripts/generate-city-banners.mjs come under the guard too. Every credit we publish
 * needs to be watched, not just the ones that happened to exist when this was written.
 * Source files are read as text rather than imported: this is a plain .mjs script and
 * the tables are .ts.
 */
function assetsFromSource() {
  const assets = {}
  const gen = readFileSync('src/lib/banners.generated.ts', 'utf8')

  const fed = /FEDERAL_BANNER: Banner = \{ url: "([^"]+)", credit: "([^"]+)" \}/.exec(gen)
  if (fed) assets['federal'] = { path: fed[1].split('/politician_photos/')[1], credit: fed[2] }

  const stateBlock = gen.slice(gen.indexOf('STATE_BANNERS'), gen.indexOf('PLACE_BANNERS'))
  for (const m of stateBlock.matchAll(/^ {2}([A-Z]{2}): \{ url: "([^"]+)", credit: "([^"]+)" \}/gm)) {
    assets['state:' + m[1]] = { path: m[2].split('/politician_photos/')[1], credit: m[3] }
  }

  // 🔴 `(?:, focus: "[^"]+")?` IS LOAD-BEARING. Place entries may carry a focus since
  // 2026-11-28. When this pattern required the line to END after the credit, every entry
  // with a focus (23 at the time) silently fell out of the asset list and the check still
  // printed "All N banners match" — green, and blind to those 23. The count assertion
  // below is what makes that failure loud instead of silent.
  const placeBlock = gen.slice(gen.indexOf('PLACE_BANNERS'))
  for (const m of placeBlock.matchAll(/^ {2}'(\d+)': \{ url: "([^"]+)", credit: "([^"]+)"(?:, focus: "[^"]+")? \}/gm)) {
    assets['place:' + m[1]] = { path: m[2].split('/politician_photos/')[1], credit: m[3] }
  }

  // Every banner line in the table must have been read. A line the patterns above do not
  // understand is a banner this check would otherwise skip without a word.
  const lines = gen.split(/\r?\n/).filter((l) => /^ {2}(?:[A-Z]{2}|'\d+'): \{ url: "/.test(l)).length
  const read = Object.keys(assets).length - (assets['federal'] ? 1 : 0)
  if (read !== lines) {
    throw new Error(`read ${read} state/place banners from banners.generated.ts but it has ${lines} — the parser has fallen behind the generator`)
  }
  return assets
}

const sha = (buf) => createHash('sha256').update(buf).digest('hex')

async function get(path, bust) {
  const url = `${BASE}/${path}${bust ? `?v=${Date.now()}` : ''}`
  const res = await fetch(url)
  if (!res.ok) return { error: `HTTP ${res.status}` }
  const buf = Buffer.from(await res.arrayBuffer())
  return { sha: sha(buf), bytes: buf.length }
}

const BANNERS_JSON = 'https://essentials.empowered.vote/banners.json'

/**
 * What Essentials publishes today, against what our generated table actually points at.
 *
 * 🔴 EVERY COMPARISON HERE IS ON BUCKET PATH. The place NAME is never touched, in
 * either direction. Essentials keys Portland ME and Portland OR identically and they
 * differ only by filename, which is precisely how a sibling app published one under
 * the other's photographer. A guard that joined on name would be a second instance of
 * the bug it is meant to catch.
 *
 * Three findings, and they are not the same severity:
 *
 *  - `retired`    we reference a path Essentials no longer lists. The asset may still
 *                 be served, so the byte check can stay green while we point at
 *                 something upstream has superseded. This is how a state republished
 *                 at `-v2` shows up on our side of the join.
 *  - `uncredited` we reference a path Essentials publishes with NO author. The
 *                 generator excludes these by design; if one is here, something put it
 *                 back by hand. A banner we cannot credit is a banner we cannot show.
 *  - `unused`     Essentials publishes a credited asset we reference nowhere. Usually
 *                 it means regenerate. Sometimes it cannot be fixed here at all: six
 *                 of these are curated images for places coverage.json gives no geoid
 *                 for, and a geoid is the only key we are allowed to use. Those are an
 *                 upstream ask, so this one is checked against a recorded baseline
 *                 rather than required to be empty.
 */
async function catalogState() {
  const res = await fetch(BANNERS_JSON)
  const text = await res.text()
  if (!res.ok || text.trimStart().startsWith('<')) {
    // A SPA origin answers an unknown path with index.html and a 200, so a withdrawn
    // export arrives as HTML rather than a 404. Say which, instead of dying in a parser.
    throw new Error(`banners.json unreadable at ${BANNERS_JSON} (HTTP ${res.status})`)
  }
  const banners = JSON.parse(text)

  const gen = readFileSync(resolve(HERE, '../src/lib/banners.generated.ts'), 'utf8')
  const used = new Set([...gen.matchAll(/politician_photos\/([^"]+)"/g)].map((m) => m[1]))
  const published = new Set(banners.assets.map((a) => a.path))
  const noAuthor = new Set((banners.uncredited || []).map((u) => u.path))

  return {
    retired: [...used].filter((p) => !published.has(p) && !noAuthor.has(p)).sort(),
    uncredited: [...used].filter((p) => noAuthor.has(p)).sort(),
    unused: banners.assets.filter((a) => !used.has(a.path)).map((a) => a.path).sort(),
  }
}

if (rebuild) {
  const assets = assetsFromSource()
  const keys = Object.keys(assets)
  console.log(`rebuilding manifest from source: ${keys.length} assets…`)
  const rebuilt = {}
  let failed = 0
  for (const k of keys) {
    const r = await get(assets[k].path, false)
    if (r.error) {
      console.error(`  FETCH FAILED ${k} ${assets[k].path} — ${r.error}`)
      failed++
      continue
    }
    rebuilt[k] = { path: assets[k].path, sha256: r.sha, bytes: r.bytes, credit: assets[k].credit }
  }
  const cat = await catalogState()
  writeFileSync(
    MANIFEST,
    `${JSON.stringify(
      {
        note: 'Generated by scripts/check-banner-drift.mjs --rebuild. See that script and src/lib/banners.ts.',
        generatedAt: new Date().toISOString().slice(0, 10),
        unusedAssets: {
          note:
            'Credited assets Essentials publishes that our generated table references nowhere. ' +
            'Mostly a banner a member could be seeing and is not, so shrink this list and never ' +
            'grow it to make the check pass: first run `npm run gen:banners`, and only record ' +
            'what survives. The exception is an asset whose geoid another banner already holds — ' +
            'counties/marion-county-in.jpg stays, because 18097 is Indianapolis as well as ' +
            'Marion. See SETTLED_UNUSED in scripts/check-banner-drift.mjs.',
          paths: cat.unused,
        },
        assets: rebuilt,
      },
      null,
      2
    )}\n`
  )
  console.log(`wrote ${MANIFEST}: ${Object.keys(rebuilt).length} assets${failed ? `, ${failed} unreachable` : ''}`)
  console.log(`  catalog baseline: ${cat.unused.length} published assets unused`)
  process.exit(failed ? 1 : 0)
}

const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'))

/* ---- catalog drift, checked BEFORE the bytes ---- */
// It needs two HTTP calls rather than 280, and it is the half that can report an asset
// the byte loop will never look at. A stale table is silent in every other check we own.
const catalog = await catalogState()
const unusedBaseline = new Set(manifest.unusedAssets?.paths ?? [])

/**
 * 🔴 THE UNUSED BASELINE IS NOT ALL ONE THING, and which kind an entry is decides
 * what you DO about it. Most are blocked upstream: coverage.json publishes no geoid
 * for the asset, a geoid is the only key we are allowed to use, and a member in that
 * place is looking at the generic fallback right now. Those are an ask Essentials can
 * answer, and the list should shrink as they answer it.
 *
 * These are the other kind, and they never leave. The asset's geoid is already held
 * by a DIFFERENT banner, so "fixing" it is a downgrade, not a repair: Indianapolis and
 * Marion County are one consolidated government on one geoid, 18097, and 18097 is
 * Indianapolis's skyline. A Marion row in coverage.json would move it to the
 * courthouse — the counties loop in generate-banners.mjs has no `!places.has(geoid)`
 * guard, and ev-accounts measured exactly that on 2026-12-02 with such a row briefly
 * in place. So Essentials deliberately ships none, and reporting this upstream asks
 * them to undo that. Any future consolidated city-county keyed on its county geoid
 * belongs in here too.
 *
 * 🔴 A settled path coming INTO use is a finding, and it FAILS the run. It is the
 * only catalog finding where regenerating is the wrong move — see the REGRESSED
 * paragraph at the bottom.
 */
const SETTLED_UNUSED = new Set(['counties/marion-county-in.jpg'])
const newlyUnused = catalog.unused.filter((p) => !unusedBaseline.has(p))
const nowUsed = [...unusedBaseline].filter((p) => !catalog.unused.includes(p))
const regressed = nowUsed.filter((p) => SETTLED_UNUSED.has(p))

const drifted = []
const inFlight = []
const broken = []

for (const [key, rec] of Object.entries(manifest.assets)) {
  const plain = await get(rec.path, false)
  if (plain.error) {
    broken.push({ key, ...rec, detail: plain.error })
    continue
  }

  // A cache-busted read that disagrees with the plain one means a swap is
  // propagating: the plain URL is serving an edge copy that is already obsolete.
  // Our credit is about to be wrong even though it matches right now.
  const bust = await get(rec.path, true)

  if (plain.sha !== rec.sha256) {
    drifted.push({ key, ...rec, got: plain })
  } else if (!bust.error && bust.sha !== plain.sha) {
    inFlight.push({ key, ...rec, got: bust })
  }
}

const total = Object.keys(manifest.assets).length

if (write) {
  for (const d of [...drifted, ...inFlight]) {
    manifest.assets[d.key].sha256 = d.got.sha
    manifest.assets[d.key].bytes = d.got.bytes
  }
  manifest.generatedAt = new Date().toISOString().slice(0, 10)
  if (manifest.unusedAssets) manifest.unusedAssets.paths = catalog.unused
  writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`)
  console.log(`Re-recorded ${drifted.length + inFlight.length} of ${total} assets.`)
  if (newlyUnused.length) {
    console.log(
      `🔴 Also recorded ${newlyUnused.length} newly-unused published asset(s). --write does NOT`
    )
    console.log('   add them to the app. Run `npm run gen:banners` and check they are still unused.')
  }
  console.log('🔴 Now RE-DERIVE the affected credits from essentials/src/lib/buildingImages.js')
  console.log('   and verify each author on its Commons File: page. Do not copy another')
  console.log("   app's table — that is how this drift reaches production in the first place.")
  process.exit(0)
}

for (const p of catalog.retired) {
  console.error(`RETIRED   ${'catalog'.padEnd(14)} ${p}`)
  console.error('          we point at this path; banners.json no longer lists it. Essentials')
  console.error('          has superseded it (a state republished at -vN looks exactly like')
  console.error('          this). Run `npm run gen:banners`, then --rebuild the manifest.')
}
for (const p of catalog.uncredited) {
  console.error(`UNCREDITED${' '.padEnd(4)}catalog      ${p}`)
  console.error('          we point at this path and Essentials publishes NO author for it.')
  console.error('          Attribution is a licence condition — remove it or get it credited.')
}
for (const p of newlyUnused) {
  console.error(`UNUSED    ${'catalog'.padEnd(14)} ${p}`)
  console.error('          Essentials publishes this credited banner and we reference it')
  console.error('          nowhere, so some place is probably showing the generic fallback.')
  console.error('          Run `npm run gen:banners` first. If it is STILL unused, establish')
  console.error('          WHICH of the two kinds it is before doing anything about it:')
  console.error('            · coverage.json publishes no geoid for it — an upstream ask.')
  console.error('              Tell Essentials; --write only records that we are waiting.')
  console.error('            · its geoid already belongs to another banner (a consolidated')
  console.error('              city-county: 18097 is Marion AND Indianapolis) — settled. Do')
  console.error('              NOT report it, or the fix takes the other banner away. Add it')
  console.error('              to SETTLED_UNUSED above, then --write.')
}
// Not good news. A settled asset is unused because its geoid is spoken for, so it coming
// into use means something upstream took that geoid off the banner that held it.
for (const p of regressed) {
  console.error(`REGRESSED ${'catalog'.padEnd(14)} ${p} is now in use, and it should not be.`)
  console.error('          It is a settled entry (see SETTLED_UNUSED): using it means its')
  console.error('          geoid has been taken from the banner that held it — most likely a')
  console.error('          coverage.json row Essentials had deliberately withheld. Find out')
  console.error('          what took it, and what 18097 resolves to now, before anything else.')
  console.error('          🔴 Do NOT clear this with gen:banners, --rebuild or --write.')
}
for (const p of nowUsed.filter((p) => !SETTLED_UNUSED.has(p))) {
  console.log(`resolved  ${'catalog'.padEnd(14)} ${p} is now in use — re-record with --write`)
}
for (const b of broken) {
  console.error(`GONE      ${b.key.padEnd(14)} ${b.path} — ${b.detail}`)
}
for (const d of drifted) {
  console.error(`DRIFTED   ${d.key.padEnd(14)} ${d.path}`)
  console.error(`          credited: ${d.credit}`)
  console.error(`          expected: ${d.sha256.slice(0, 16)} (${d.bytes} b)`)
  console.error(`          serving:  ${d.got.sha.slice(0, 16)} (${d.got.bytes} b)`)
}
for (const f of inFlight) {
  console.error(`IN FLIGHT ${f.key.padEnd(14)} ${f.path}`)
  console.error(`          plain URL matches, but a cache-busted read differs — a swap`)
  console.error(`          is propagating and this credit is about to be wrong:`)
  console.error(`          ${f.credit}`)
}

const bytesBad = broken.length + drifted.length + inFlight.length
const catalogBad =
  catalog.retired.length + catalog.uncredited.length + newlyUnused.length + regressed.length

if (bytesBad === 0 && catalogBad === 0) {
  console.log(`All ${total} shared-library banners match their recorded bytes.`)
  const settled = [...unusedBaseline].filter((p) => SETTLED_UNUSED.has(p)).length
  console.log(
    `Catalog matches too: every credited asset Essentials publishes is either in use or in ` +
      `the recorded unused baseline — ${unusedBaseline.size}: ${unusedBaseline.size - settled} ` +
      `blocked upstream (no geoid published), ${settled} settled and staying (geoid already ` +
      `held by another banner).`
  )
  process.exit(0)
}

if (bytesBad) {
  console.error(
    `\n${bytesBad} of ${total} assets need attention. The image changed; the credit did not.\n` +
      'Re-derive the credits from Essentials\' registry, verify authors on Commons, then\n' +
      'run with --write to re-record.'
  )
}
const staleBad = catalogBad - regressed.length
if (staleBad) {
  // Deliberately a separate paragraph: the fix is a different one. Byte drift is
  // re-verify-then---write. Catalog drift is regenerate, and --write there only records
  // that we have given up on an asset we cannot key.
  console.error(
    `\n${staleBad} catalog finding(s). These are NOT byte drift and --write is not the fix:\n` +
      'our generated table is a cache of Essentials\' catalog and has fallen behind it.\n' +
      'Run `npm run gen:banners`, then `node scripts/check-banner-drift.mjs --rebuild`.'
  )
}
if (regressed.length) {
  // 🔴 The one catalog finding where the standard catalog fix is the wrong move, which is
  // why it gets its own paragraph rather than being folded into the count above. Our table
  // has NOT fallen behind Essentials' catalog here — it is tracking it into a regression,
  // and every instruction in that other paragraph records the regression as the new normal.
  // --rebuild is the sharpest: it drops the path from the unused baseline, and the run is
  // green from then on with the displaced banner still gone.
  console.error(
    `\n${regressed.length} REGRESSED finding(s), and these are the opposite case: do NOT run\n` +
      'gen:banners, --rebuild or --write to clear them. The table has not fallen behind the\n' +
      'catalog — it is following it somewhere it should not go, and every one of those\n' +
      'commands records that as the new normal. Find out what took the geoid first.'
  )
}
process.exit(1)
