#!/usr/bin/env node
/**
 * shoot-admin.mjs — drive /admin in both schemes and both breakpoints.
 *
 * Not a guard: a harness, like shoot-banners. It writes PNGs AND asserts the
 * things a PNG cannot show — that the list actually paginated, that the row
 * count is the fixture's and not a truncated page, and that the dark class is
 * what was asked for.
 *
 * 🔴 Playwright's `colorScheme` option does nothing in this app: index.html's
 * bootstrap ignores prefers-color-scheme and reads the `ev_theme` cookie. Set the
 * cookie on the context and ASSERT the class, or a four-way run is silently two.
 *
 * Run: npm run with-dev -- "node scripts/shoot-admin.mjs --port {port}"
 */
import { mkdirSync } from 'node:fs'
import { execSync } from 'node:child_process'

const portArg = process.argv.indexOf('--port')
const PORT = portArg > -1 ? process.argv[portArg + 1] : '5173'
const ORIGIN = `http://localhost:${PORT}`

const globalRoot = execSync('npm root -g').toString().trim()
const mod = await import(`file://${globalRoot.replace(/\\/g, '/')}/playwright/index.mjs`)
const chromium = mod.chromium ?? mod.default?.chromium

mkdirSync('admin-shots', { recursive: true })

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 1000 },
  { name: 'mobile', width: 390, height: 844 },
]
const SCHEMES = ['dark', 'light']

let failed = 0
const say = (ok, label, detail) => {
  if (ok) console.log(`PASS  ${label}`)
  else { failed += 1; console.log(`FAIL  ${label}${detail ? `\n        ${detail}` : ''}`) }
}

const browser = await chromium.launch()

for (const scheme of SCHEMES) {
  for (const vp of VIEWPORTS) {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } })
    await context.addCookies([
      { name: 'ev_theme', value: scheme, domain: 'localhost', path: '/' },
    ])
    const page = await context.newPage()
    await page.goto(`${ORIGIN}/admin`, { waitUntil: 'networkidle' })

    const isDark = await page.evaluate(() => document.documentElement.classList.contains('dark'))
    say(isDark === (scheme === 'dark'), `${scheme}/${vp.name}: the page really is in ${scheme} mode`,
      `documentElement.dark = ${isDark}; the ev_theme cookie did not take and this shot is mislabelled.`)

    await page.waitForSelector('h1', { timeout: 10_000 })
    const heading = await page.textContent('h1')
    say(heading?.trim() === 'Communities', `${scheme}/${vp.name}: the console rendered`,
      `h1 was ${JSON.stringify(heading)} — "Not found." means the super-admin gate refused the dev id.`)

    await page.screenshot({ path: `admin-shots/admin-${scheme}-${vp.name}-top.png` })

    // 🔴 ':visible' is load-bearing. The /admin route HIDES AppShell with
    // display:none rather than unmounting it, so a bare h2 selector counts six
    // headings from a screen nobody is looking at — it read 57 against a 51-row
    // fixture and would have gone on 'passing' at any fixture size.
    // The fixture is 51 rows against PAGE_LIMIT 50: the first page must be 50,
    // and "Show more" must exist. A fixture of five would render a correct-looking
    // console and prove nothing about the boundary.
    const firstPage = await page.locator('h2:visible').count()
    say(firstPage === 50, `${scheme}/${vp.name}: first page holds 50 rows, not the whole fixture`,
      `found ${firstPage}`)

    const showMore = page.getByRole('button', { name: /show more/i })
    say(await showMore.count() === 1, `${scheme}/${vp.name}: another page is offered`,
      'no "Show more" — getNextPageParam ended the list at the first page.')

    if (await showMore.count() === 1) {
      await showMore.click()
      await page.waitForFunction(() => [...document.querySelectorAll('h2')].filter((h) => h.offsetParent !== null).length > 50, null, { timeout: 5000 })
      const total = await page.locator('h2:visible').count()
      say(total === 51, `${scheme}/${vp.name}: the second page completes the list at 51`,
        `found ${total}`)
      say(await showMore.count() === 0, `${scheme}/${vp.name}: the short page ends the list`,
        '"Show more" is still offered after the last page.')
    }

    await page.screenshot({ path: `admin-shots/admin-${scheme}-${vp.name}.png`, fullPage: false })
    await context.close()
  }
}

await browser.close()
console.log(`\n${failed === 0 ? 'ALL PASS' : `${failed} FAIL`}`)
process.exit(failed === 0 ? 0 : 1)
