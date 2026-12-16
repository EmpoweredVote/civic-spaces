#!/usr/bin/env node
/**
 * Screenshots the two nav-rail panels — Friends and the Member Directory —
 * 12 states x light/dark x desktop/mobile.
 *
 * 🔴 WHY A HARNESS AND NOT THE APP. AppShell gates both on `isAuthenticated`,
 * and the directory additionally on the member's OWN slices. They read
 * civic_spaces.friendships and slice_members, so on localhost their states need
 * a real account with real friends, real requests, real slice membership and a
 * real failure. /panel-harness.html mounts the presentational `FriendsPanel`
 * and `DirectoryPanel` on src/mocks/panelMembers.ts instead, so the design
 * check runs with no credentials and touches no member data.
 *
 *   npm run dev                      # note the port it prints
 *   node scripts/shoot-panels.mjs [--port 5173] [--out panel-shots]
 *
 * Requires Playwright (global install is fine — see shoot-banners.mjs).
 *
 * It also measures the painted contrast of the panel's text through a canvas,
 * because `toBeVisible()` and a clean render prove nothing about legibility, and
 * Tailwind v4 emits oklch() so parsing getComputedStyle().color as rgb() reports
 * confident nonsense. One failing pair is a finding; everything failing at ~1:1
 * is the fillStyle bug described in CLAUDE.md.
 */
import { mkdirSync } from 'node:fs'

const arg = (flag, fallback) => {
  const i = process.argv.indexOf(flag)
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback
}

const PORT = arg('--port', '5173')
const OUT = arg('--out', 'panel-shots')
const BASE = `http://localhost:${PORT}/panel-harness.html`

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
  console.error('then:  npx playwright install chromium')
  process.exit(1)
}

/** Keep in step with CASES in src/dev/PanelHarness.tsx. */
const CASES = [
  'friends-requests', 'friends-only', 'friends-empty', 'friends-loading', 'friends-error',
  'directory-list', 'directory-search', 'directory-settling', 'directory-no-results', 'directory-empty',
  'directory-loading', 'directory-error',
]
const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
]

/**
 * Resolves a colour the only way that is trustworthy here: paint it and read the
 * pixel back. Setting ctx.fillStyle is NOT resolving it — Chromium accepts
 * oklch() and hands the same string straight back.
 */
const CONTRAST_PROBE = () => {
  /**
   * Resolve ANY CSS colour to non-premultiplied [r,g,b,a]. Painting is the whole
   * point: `ctx.fillStyle = 'oklch(...)'` hands the same string back, so a probe
   * that reads fillStyle parses `0.446 0.03 256.802` as RGB and reports ~1:1 for
   * perfectly legible text.
   */
  const parse = (color) => {
    const c = document.createElement('canvas')
    c.width = 1
    c.height = 1
    const ctx = c.getContext('2d')
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = color
    ctx.fillRect(0, 0, 1, 1)
    const d = ctx.getImageData(0, 0, 1, 1).data
    return [d[0], d[1], d[2], d[3] / 255]
  }

  const over = ([r, g, b, a], base) => [
    r * a + base[0] * (1 - a),
    g * a + base[1] * (1 - a),
    b * a + base[2] * (1 - a),
  ]

  const lum = ([r, g, b]) => {
    const f = (v) => {
      v /= 255
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
    }
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
  }

  /**
   * 🔴 The backdrop under an element is the WHOLE ancestor chain composited, not
   * the first ancestor with a non-zero alpha. Stopping at the first one read
   * `bg-white/[0.03]` as solid white and called `text-gray-100` on it 1.1:1 —
   * twelve confident findings that were all this bug. Composite root-first.
   */
  const backdropOf = (el) => {
    const chain = []
    for (let n = el; n; n = n.parentElement) chain.push(getComputedStyle(n).backgroundColor)
    let base = [255, 255, 255]
    for (let i = chain.length - 1; i >= 0; i--) {
      const rgba = parse(chain[i])
      if (rgba[3] === 0) continue
      base = over(rgba, base)
    }
    return base
  }

  const out = []
  const dialog = document.querySelector('[role="dialog"]')
  if (!dialog) return out
  for (const el of dialog.querySelectorAll('h2, h3, p, span, button, input, a, label')) {
    const text = (el.textContent ?? '').trim()
    // react-loading-skeleton fills its boxes with a zero-width non-joiner. That is
    // spacing, not text, and grading it produced 12 "failures" per shot.
    if (!/[\p{L}\p{N}]/u.test(text)) continue
    if (el.children.length > 0) continue
    const cs = getComputedStyle(el)
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue
    const r = el.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) continue

    const base = backdropOf(el)
    const fg = over(parse(cs.color), base)
    const L1 = lum(fg)
    const L2 = lum(base)
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)
    const sizePx = parseFloat(cs.fontSize)
    const bold = Number(cs.fontWeight) >= 700
    const large = sizePx >= 24 || (bold && sizePx >= 18.66)
    out.push({
      text: text.slice(0, 32),
      ratio: Math.round(ratio * 100) / 100,
      need: large ? 3 : 4.5,
      pass: ratio >= (large ? 3 : 4.5),
    })
  }
  return out
}

mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch()
let problems = 0
let shots = 0

for (const theme of ['light', 'dark']) {
  for (const vp of VIEWPORTS) {
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: 2,
      // 🔴 Playwright's colorScheme option does nothing here: index.html ignores
      // prefers-color-scheme on purpose. The cookie is the switch. The harness page
      // has no inline bootstrap, so the class is also toggled after load.
      reducedMotion: 'reduce',
    })
    await ctx.addCookies([
      { name: 'ev_theme', value: theme, domain: 'localhost', path: '/' },
    ])
    for (const c of CASES) {
      const page = await ctx.newPage()
      const errors = []
      // Importing FriendsList pulls in the supabase client, which tries to refresh
      // a session the harness does not have. That 401 is expected and is not a
      // finding; anything else is.
      const BENIGN = /401 \(Unauthorized\)/
      page.on('console', (m) => {
        if (m.type() === 'error' && !BENIGN.test(m.text())) errors.push(m.text())
      })
      page.on('pageerror', (e) => errors.push(String(e)))

      await page.addInitScript((t) => localStorage.setItem('ev:color-scheme', t), theme)
      await page.goto(`${BASE}?case=${c}`, { waitUntil: 'networkidle' })
      await page.evaluate(
        (t) => document.documentElement.classList.toggle('dark', t === 'dark'),
        theme
      )
      // The spring has to settle, or the shot catches the panel mid-entrance.
      await page.waitForTimeout(600)

      const name = `${theme}-${vp.name}-${c}`
      await page.screenshot({ path: `${OUT}/${name}.png` })
      shots++

      /**
       * 🔴 A viewport shot of a scrolling panel never contains its own end. The
       * "Showing the first 50 matches" line and the Load more button live below
       * the fold of every long case, so without this pass they were shipped
       * unlooked-at. Only taken when the list actually scrolls.
       */
      const scrolled = await page.evaluate(() => {
        const dialog = document.querySelector('[role="dialog"]')
        if (!dialog) return false
        const area = [...dialog.querySelectorAll('div')].find(
          (d) => d.scrollHeight > d.clientHeight + 8 && getComputedStyle(d).overflowY === 'auto'
        )
        if (!area) return false
        area.scrollTop = area.scrollHeight
        return true
      })
      if (scrolled) {
        await page.waitForTimeout(150)
        await page.screenshot({ path: `${OUT}/${name}-end.png` })
        shots++
      }

      const probes = await page.evaluate(CONTRAST_PROBE)
      const fails = probes.filter((p) => !p.pass)
      problems += errors.length + fails.length
      console.log(
        `${name}: ${probes.length} text nodes, ${fails.length} under AA` +
          `${errors.length ? `, ERRORS: ${errors.join(' | ')}` : ''}`
      )
      for (const f of fails) {
        console.log(`   ${f.ratio}:1 (needs ${f.need}) — "${f.text}"`)
      }
      await page.close()
    }
    await ctx.close()
  }
}
await browser.close()

console.log(`\nWrote ${shots} screenshots to ${OUT}/. NOW LOOK AT THEM — a clean contrast`)
console.log('run only proves the text is legible, not that the panel is any good.')
process.exit(problems > 0 ? 1 : 0)
