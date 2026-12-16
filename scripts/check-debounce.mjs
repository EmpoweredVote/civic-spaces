#!/usr/bin/env node
/**
 * Measures that `useDebounced` collapses a burst of typing into ONE settled
 * value — the primitive both panel searches sit on since the Member Directory
 * stopped firing a query per keystroke.
 *
 * 🔴 WHY A PROBE AND NOT THE PANEL. The panel cases in the harness mount the
 * PRESENTATIONAL panels, which never call the hook, and the wired directory
 * needs a signed-in member with real slice membership. So the hook would
 * otherwise ship verified only by reading it. /panel-harness.html?case=
 * debounce-probe mounts it on a plain input and records each settled value on
 * `window`, outside React — the page runs in StrictMode, where a mount effect
 * fires twice, so this asserts on DISTINCT values, which that cannot move.
 *
 *   npm run dev                  # note the port it prints
 *   node scripts/check-debounce.mjs [--port 5173]
 *
 * Requires Playwright (global install is fine — see shoot-banners.mjs).
 */
const arg = (flag, fallback) => {
  const i = process.argv.indexOf(flag)
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback
}

const PORT = arg('--port', '5173')
const URL = `http://localhost:${PORT}/panel-harness.html?case=debounce-probe`

/** The hook's own delay. Keep in step with DEBOUNCE_MS in useMemberSearch.ts. */
const DEBOUNCE_MS = 250
const TYPED = 'sampler'

async function loadChromium() {
  for (const spec of ['playwright', await globalSpec()]) {
    if (!spec) continue
    try {
      const mod = await import(spec)
      const c = mod.chromium ?? mod.default?.chromium
      if (c) return c
    } catch { /* try the next location */ }
  }
  return null
}

async function globalSpec() {
  try {
    const { execFileSync } = await import('node:child_process')
    const root = execFileSync('npm', ['root', '-g'], { encoding: 'utf8', shell: true }).trim()
    if (!root) return null
    const { pathToFileURL } = await import('node:url')
    const { join } = await import('node:path')
    return pathToFileURL(join(root, 'playwright', 'index.js')).href
  } catch {
    return null
  }
}

const chromium = await loadChromium()
if (!chromium) {
  console.error('Playwright not found locally or globally. Install it with:')
  console.error('  npm i -D playwright   (or:  npm i -g playwright)')
  process.exit(1)
}

const browser = await chromium.launch()
const page = await browser.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
await page.goto(URL, { waitUntil: 'networkidle' })

const input = page.locator('[data-probe="input"]')
await input.waitFor({ timeout: 5000 })

// Clear what the mount recorded, so the burst is measured on its own.
await page.evaluate(() => {
  window.__settled = []
  window.__typed = 0
})

// Type faster than the debounce. `delay` is per character, well under 250ms.
await input.pressSequentially(TYPED, { delay: 30 })

// 🔴 Wait for the settle to HAPPEN; do not sleep a fixed span and hope. The
// dev-server step in guards.yml carries this rule one job over, and the
// failure shape is identical here: on a loaded runner a settle that lands late
// turns this guard red and reads as "the debounce is broken" when the debounce
// is fine. This step has never run on a PR, so its first execution is also the
// first chance it has to flake.
//
// Two waits, because the assertion is "settles exactly ONCE", not "settles".
//   1. Poll until the burst produces its first settle at all. Generous, since
//      the only thing being tolerated is a slow machine.
//   2. Then hold a quiet window longer than the debounce itself. A correct
//      hook emits nothing more in it; a broken one has already emitted every
//      keystroke before the poll even returned, so the distinct count still
//      separates them.
// Neither wait can turn a red into a green — they cannot suppress a settle
// that fired, only stop a slow machine from inventing a failure. If the settle
// never arrives, __settled stays empty and the distinct-count check below
// reports 0, which is a different number from both 1 and 7.
await page
  .waitForFunction(() => (window.__settled ?? []).length > 0, null, { timeout: 10_000 })
  .catch(() => {})
await page.waitForTimeout(DEBOUNCE_MS + 150)

const { settled, typed, shown } = await page.evaluate(() => ({
  settled: window.__settled ?? [],
  typed: window.__typed ?? 0,
  shown: document.querySelector('[data-probe="settled"]')?.textContent ?? '',
}))

await browser.close()

const distinct = [...new Set(settled)]
const problems = []

// The control: without this, a debounce that "passes" because nothing typed.
if (typed !== TYPED.length) {
  problems.push(`typed ${typed} characters, expected ${TYPED.length} — the burst did not happen`)
}
// The measurement: a burst of 7 keystrokes must settle once, not seven times.
if (distinct.length !== 1) {
  problems.push(
    `settled on ${distinct.length} distinct values ${JSON.stringify(distinct)}, expected 1`
  )
}
// And it must settle on what is actually in the box.
if (shown !== TYPED) {
  problems.push(`settled value is ${JSON.stringify(shown)}, expected ${JSON.stringify(TYPED)}`)
}
problems.push(...errors.map((e) => `page error: ${e}`))

console.log(
  `typed ${typed} chars in a burst → ${settled.length} settle(s), ` +
    `${distinct.length} distinct ${JSON.stringify(distinct)}`
)

if (problems.length) {
  for (const p of problems) console.error(`  ✗ ${p}`)
  process.exit(1)
}
console.log('✓ a burst of typing collapses to one settled value, and it is the typed one.')
