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

    // ---- the create form -------------------------------------------------
    // 🔴 The moderator picker needs `discoverable_members`, so on a fresh clone it
    //    returns nothing and the form can never reach `ready`. That is exactly why
    //    the DISABLED arm is worth asserting here: it is the state a fresh clone
    //    can actually reach, and a submit button that was enabled without a
    //    moderator would create an un-runnable community.
    const openForm = page.getByRole('button', { name: /stand up a community/i })
    say(await openForm.count() === 1, `${scheme}/${vp.name}: the create form is offered`,
      'no "Stand up a community" button on the console.')
    await openForm.first().click()

    await page.fill('#community-name', 'Test Neighbours Association')
    const derived = await page.inputValue('#community-slug')
    say(derived === 'test-neighbours-association',
      `${scheme}/${vp.name}: the slug derives from the name`,
      `slug was ${JSON.stringify(derived)}`)

    // Typing a slug stops the derivation: a hand-edited slug must not be
    // overwritten by the next keystroke in the name field.
    await page.fill('#community-slug', 'neighbours')
    await page.fill('#community-name', 'Test Neighbours Association Two')
    const kept = await page.inputValue('#community-slug')
    say(kept === 'neighbours', `${scheme}/${vp.name}: a hand-edited slug is not overwritten`,
      `slug was ${JSON.stringify(kept)}`)

    const submit = page.getByRole('button', { name: /^create$/i })
    say(await submit.isDisabled(), `${scheme}/${vp.name}: submit is refused with no moderator chosen`,
      'Create is enabled without a first moderator — that creates an un-runnable community.')

    await page.screenshot({ path: `admin-shots/admin-${scheme}-${vp.name}-form.png` })

    // 🔴 MEASURE THE PAINTED PIXELS. Tailwind v4 emits oklch(), so parsing
    //    getComputedStyle().color as rgb() reports confident nonsense -- and
    //    setting ctx.fillStyle is NOT resolving it either: Chromium hands oklch()
    //    straight back, so a probe that reads fillStyle parses "0.44 0.03 256" as
    //    RGB and reports ~1:1 for perfectly legible text. fillRect, then read one
    //    pixel with getImageData.
    //    The subject is the DISABLED Create button: `disabled:opacity-50` on a
    //    control containing text was the first version of it, and opacity on a
    //    group containing text has already shipped a declared 5.62:1 as a painted
    //    2.56:1 in this codebase.
    const ratio = await page.evaluate(() => {
      const btn = [...document.querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === 'Create')
      if (!btn) return null
      const cs = getComputedStyle(btn)
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 1
      const ctx = canvas.getContext('2d')
      const px = (colour) => {
        ctx.clearRect(0, 0, 1, 1)
        ctx.fillStyle = colour
        ctx.fillRect(0, 0, 1, 1)
        const d = ctx.getImageData(0, 0, 1, 1).data
        return [d[0], d[1], d[2]]
      }
      const lum = ([r, g, b]) => {
        const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
      }
      const a = lum(px(cs.color)), b = lum(px(cs.backgroundColor))
      const hi = Math.max(a, b), lo = Math.min(a, b)
      return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100
    })
    // 4.5:1 is AA for body text. A disabled control is exempt under WCAG, but this
    // project's standard does not run two bars, and the label still has to be read.
    say(ratio !== null && ratio >= 4.5,
      `${scheme}/${vp.name}: the disabled Create label measures ${ratio}:1 against its own fill`,
      `${ratio}:1 is under the 4.5:1 floor. If it is near 1:1, the probe read fillStyle instead of a painted pixel.`)
    await page.getByRole('button', { name: /^cancel$/i }).click()

    // 🔴 ':visible' is load-bearing. The /admin route HIDES AppShell with
    // display:none rather than unmounting it, so a bare h2 selector counts six
    // headings from a screen nobody is looking at — it read 57 against a 51-row
    // fixture and would have gone on 'passing' at any fixture size.
    // The fixture is 51 rows against PAGE_LIMIT 50: the first page must be 50,
    // and "Show more" must exist. A fixture of five would render a correct-looking
    // console and prove nothing about the boundary.
    // ⚠ SCOPED BY TESTID, NOT BY TAG. This counted `h2:visible` until plan 3
    //   added two sections of its own to the console -- and then reported 52 for
    //   a 50-row page, which reads exactly like broken pagination. A tag count is
    //   a positional selector wearing a different hat: it outlives the thing it
    //   was aimed at and keeps answering.
    const firstPage = await page.locator('[data-testid="admin-community"]:visible').count()
    say(firstPage === 50, `${scheme}/${vp.name}: first page holds 50 rows, not the whole fixture`,
      `found ${firstPage}`)

    const showMore = page.getByRole('button', { name: /show more/i })
    say(await showMore.count() === 1, `${scheme}/${vp.name}: another page is offered`,
      'no "Show more" — getNextPageParam ended the list at the first page.')

    if (await showMore.count() === 1) {
      await showMore.click()
      // ⚠ The same tag-count trap one line down: this waited on `h2` > 50, which
      //   plan 3's two extra sections made true BEFORE the click resolved -- so
      //   the wait returned instantly and the assertion below read the first page.
      await page.waitForFunction(
        () => [...document.querySelectorAll('[data-testid="admin-community"]')]
          .filter((h) => h.offsetParent !== null).length > 50,
        null,
        { timeout: 5000 },
      )
      const total = await page.locator('[data-testid="admin-community"]:visible').count()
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
