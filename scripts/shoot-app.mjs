#!/usr/bin/env node
/**
 * Signed-in visual check of the REAL app — the pass scripts/shoot-banners.mjs cannot do.
 *
 * The harness mounts HeroBanner in isolation. This drives AppShell itself, so it is the
 * only thing that exercises the photoUrl/credit precedence (a DB photo_url overrides the
 * shared library and carries no credit), useJurisdictionName, and the banner sitting in
 * the real feed column beside the sidebar.
 *
 * 🔴 NEEDS A SIGNED-IN BROWSER STATE, AND IT HOLDS A REAL CREDENTIAL.
 * The app signs in from the accounts API's httpOnly session cookie (audit F6-04),
 * and is to stop taking a token from the address (audit F6-05). So this script keeps
 * its OWN signed-in browser state, with its own session, in a gitignored file:
 *   1. `npm run dev`
 *   2. `node scripts/shoot-app.mjs --login` opens a browser on the local sign-in
 *      page (/dev-sign-in). Sign in there; the window closes by itself and the
 *      state (the session cookie, stored for localhost by ev-ui's dev proxy) is
 *      saved to `.auth-state.local.json`.
 *   3. `node scripts/shoot-app.mjs` runs headless from that state, and saves it
 *      again at the end, because the session check rotates the cookie.
 *
 * Do not copy a cookie out of your own browser instead: the session check rotates
 * it, and two browsers sharing one refresh token can get the whole session
 * revoked. The state file is never printed or logged. Delete it when you are done.
 *
 *   npm run dev
 *   node scripts/shoot-app.mjs [--port 5173] [--out app-shots] [--login]
 */
import { mkdirSync, existsSync } from 'node:fs'

const arg = (flag, fallback) => {
  const i = process.argv.indexOf(flag)
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback
}

const PORT = arg('--port', '5173')
const OUT = arg('--out', 'app-shots')
const STATE_FILE = arg('--state-file', '.auth-state.local.json')
const LOGIN = process.argv.includes('--login')
const ORIGIN = `http://localhost:${PORT}`

if (!LOGIN && !existsSync(STATE_FILE)) {
  console.error(`No ${STATE_FILE}. Run once with --login first; see the header of this file.`)
  process.exit(1)
}

/**
 * Playwright is not a dependency of this repo. Resolve a local devDependency first,
 * then a global install. The global package is CommonJS, so the namespace exposes
 * chromium under `default` — read both, or this silently yields undefined.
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

const chromium = await loadChromium()
if (!chromium) {
  console.error('Playwright not found locally or globally:  npm i -D playwright')
  process.exit(1)
}

const TABS = ['State', 'Federal']
const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 1000 },
  { name: 'mobile', width: 390, height: 844 },
]

if (LOGIN) {
  const browser = await chromium.launch({ headless: false })
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  await page.goto(`${ORIGIN}/dev-sign-in`)
  console.log('Sign in in the browser window. Waiting up to 5 minutes...')
  // Signed in = the session check answers 200 with a token, for this browser.
  const deadline = Date.now() + 5 * 60 * 1000
  let ok = false
  while (!ok && Date.now() < deadline) {
    await page.waitForTimeout(2000)
    ok = await page
      .evaluate(() => fetch('/api/auth/session', { credentials: 'same-origin' }).then((r) => r.ok))
      .catch(() => false)
  }
  if (ok) await ctx.storageState({ path: STATE_FILE })
  await browser.close()
  console.log(ok ? `Signed in. State saved to ${STATE_FILE}.` : 'Gave up: never signed in.')
  process.exit(ok ? 0 : 1)
}

mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch()

/**
 * ONE context, ONE page load, then eight shots by manipulating the live page.
 *
 * One load is also faster and more faithful than one per combination: switching tabs
 * by click is what AppShell actually does, and every feed panel is already mounted,
 * so a tab switch is a CSS reveal, not a fetch.
 */
const ctx = await browser.newContext({ viewport: VIEWPORTS[0], deviceScaleFactor: 2, storageState: STATE_FILE })
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

// Signed in by the session cookie in the saved state, never by a token in the
// address (audit F6-05) or in storage (F6-04).
await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded' })

try {
  await page.waitForSelector('[aria-label="Slice tabs"]', { timeout: 20000 })
} catch {
  const body = await page.evaluate(() => document.body.innerText.slice(0, 300).replace(/\s+/g, ' '))
  console.error('Never reached the signed-in shell. Page said:')
  console.error(`  ${body}`)
  console.error(errors.length ? `  errors: ${errors.slice(0, 3).join(' | ')}` : '')
  console.error(`If the session expired, run again with --login.`)
  await browser.close()
  process.exit(1)
}
console.log('Signed-in shell reached.')

for (const tab of TABS) {
  try {
    await page.getByRole('button', { name: new RegExp(`^${tab}`) }).first().click({ timeout: 10000 })
  } catch (e) {
    console.error(`could not click the ${tab} tab: ` + String(e).slice(0, 120))
    continue
  }
  await page.waitForTimeout(1500) // let the banner image decode + fade in

  for (const theme of ['light', 'dark']) {
    await page.evaluate((t) => {
      localStorage.setItem('ev:color-scheme', t)
      document.documentElement.classList.toggle('dark', t === 'dark')
    }, theme)

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await page.waitForTimeout(600)

      const seen = await page.evaluate(() => {
        const h2 = document.querySelector('h2')
        const img = [...document.querySelectorAll('img')].find((i) => i.naturalWidth > 400)
        const credit = [...document.querySelectorAll('p')]
          .map((p) => (p.textContent || '').trim())
          .find((t) => /via Wikimedia|via Wikipedia/.test(t))

        // 🔴 THE ACTUAL REGRESSION TEST. The banner bug was never a render failure — the
        // banner existed and had been scrolled off by the browser's scroll anchoring when
        // it was inserted above already-laid-out posts. A screenshot alone cannot tell
        // "no banner" from "banner scrolled out of view", so measure it: the feed's
        // scrollTop must be 0 on arrival, and the banner's top must be inside the box.
        const scroller = [...document.querySelectorAll('div')].find(
          (d) => d.scrollHeight > d.clientHeight + 4 && getComputedStyle(d).overflowY === 'auto'
        )
        const banner = img ? img.closest('div[class*="aspect-"]') : null
        const sr = scroller ? scroller.getBoundingClientRect() : null
        const br = banner ? banner.getBoundingClientRect() : null
        return {
          heading: h2 ? h2.textContent : null,
          banner: img ? img.src.split('/').slice(-2).join('/') : null,
          credit: credit || null,
          scrollTop: scroller ? Math.round(scroller.scrollTop) : null,
          bannerVisible: sr && br ? br.bottom > sr.top && br.top < sr.bottom : null,
        }
      })

      await page.screenshot({ path: `${OUT}/${tab.toLowerCase()}-${theme}-${vp.name}.png` })
      console.log(
        `${tab}/${theme}/${vp.name}: scrollTop=${seen.scrollTop} bannerVisible=${seen.bannerVisible} ` +
          `banner=${seen.banner} credit=${seen.credit ? 'yes' : 'NONE'} h2="${seen.heading}"`
      )
    }
  }
}

if (errors.length) console.log(`
console/page errors: ${errors.slice(0, 3).join(' | ')}`)
// The session check rotated the cookie; keep the new one for the next run.
await ctx.storageState({ path: STATE_FILE })
await ctx.close()
await browser.close()
console.log(`\n8 screenshots in ${OUT}/. LOOK AT THEM. Then delete ${STATE_FILE}.`)
