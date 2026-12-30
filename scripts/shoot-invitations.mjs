/**
 * Drives `/invitations` four ways — dark/light x desktop/mobile — Phase 20-02 plan 2.
 *
 * Run:  npm run with-dev -- "npm run shoot:invitations -- --port {port}"
 *
 * 🔴 PLAYWRIGHT'S `colorScheme` OPTION DOES NOTHING HERE. index.html's bootstrap
 * ignores prefers-color-scheme on purpose and reads the `ev_theme` cookie, so a
 * context asking for light still renders dark and a "four-way" run silently
 * becomes two. The cookie is set, and the `dark` class is ASSERTED against what
 * was asked for before anything else is believed.
 *
 * 🔴 ':visible' IS LOAD-BEARING in every count. `/invitations` hides AppShell
 * with display:none rather than unmounting it, so a bare selector counts headings
 * that are not on screen. In plan 1 that read 57 rows against a 51-row fixture —
 * and it would have "passed" at any fixture size.
 *
 * 🔴 THE THREE FIXTURES EXIST TO EXERCISE THE BYLINE AT ONE, TWO AND THREE
 * MODERATORS. The plural form is live in production today (EV Volunteer Team has
 * two), so a harness that only ever sees one name proves nothing about the form
 * most communities will use.
 */
import { execSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'

const portArg = process.argv.indexOf('--port')
const PORT = portArg > -1 ? process.argv[portArg + 1] : '5173'
const ORIGIN = `http://localhost:${PORT}`

const globalRoot = execSync('npm root -g').toString().trim()
const mod = await import(`file://${globalRoot.replace(/\\/g, '/')}/playwright/index.mjs`)
const chromium = mod.chromium ?? mod.default?.chromium

mkdirSync('invite-shots', { recursive: true })

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 1000 },
  { name: 'mobile', width: 390, height: 844 },
]
const SCHEMES = ['dark', 'light']

// The exact strings the card must render. Kept here as literals DELIBERATELY:
// this harness is the independent witness, so it must not import the module it
// is checking — that would make it agree with any value the module happened to
// hold. check:write-access 102 pins the module; this pins what reaches the glass.
const EXPECT = {
  whoCanRead: 'WHO CAN READ THIS',
  whoCant: "WHO CAN'T",
  howModerationWorks: 'HOW MODERATION WORKS',
  profileLine: 'Your membership stays off your profile unless you turn it on.',
  bullet1: 'Moderators can remove posts and remove members',
  bullet2: 'Every removal is shown to members, with the reason',
}
const BYLINES = [
  'Moderated by Ada Fairweather',
  'Moderated by Grace Okonkwo and Idris Bell',
  'Moderated by Edsger Lund and 2 others',
]

let failed = 0
const say = (ok, label, detail) => {
  if (ok) console.log(`PASS  ${label}`)
  else { failed += 1; console.log(`FAIL  ${label}${detail ? `\n        ${detail}` : ''}`) }
}

const browser = await chromium.launch()

for (const scheme of SCHEMES) {
  for (const vp of VIEWPORTS) {
    const tag = `${scheme}/${vp.name}`
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } })
    await context.addCookies([{ name: 'ev_theme', value: scheme, domain: 'localhost', path: '/' }])
    const page = await context.newPage()
    await page.goto(`${ORIGIN}/invitations`, { waitUntil: 'networkidle' })

    const isDark = await page.evaluate(() => document.documentElement.classList.contains('dark'))
    say(isDark === (scheme === 'dark'), `${tag}: the page really is in ${scheme} mode`,
      `documentElement.dark = ${isDark}; the ev_theme cookie did not take and this run is mislabelled.`)

    await page.waitForSelector('article:visible', { timeout: 10_000 })

    const cards = await page.locator('article:visible').count()
    say(cards === 3, `${tag}: three invitations rendered`,
      `counted ${cards}. The fixtures carry one, two and three moderators on purpose.`)

    const body = await page.locator('main, body').first().innerText()

    for (const [key, text] of Object.entries(EXPECT)) {
      say(body.includes(text), `${tag}: the card renders ${key} verbatim`,
        `"${text}" is not on screen. This copy is the terms people accept on.`)
    }

    // 🔴 ALL THREE BYLINE FORMS, not just the first. The singular case passing
    // says nothing about the two- and three-name forms.
    for (const byline of BYLINES) {
      say(body.includes(byline), `${tag}: byline "${byline}"`,
        'the byline is generated from the moderator list; this form did not render.')
    }

    // 🔴 HIT-TEST, not presence. A control can render perfectly and sit under
    // another layer — PR #92 shipped a licence link beneath the content layer's
    // padding, invisible to every PNG and to tsc.
    const reachable = await page.evaluate(() => {
      const btn = [...document.querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === 'Accept')
      if (!btn) return 'no Accept button'
      const r = btn.getBoundingClientRect()
      if (r.width === 0 || r.height === 0) return 'zero-sized'
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      return btn.contains(hit) ? 'ok' : `covered by <${hit?.tagName.toLowerCase()}>`
    })
    say(reachable === 'ok', `${tag}: Accept is reachable at its own centre`, reachable)

    // 🔴 PAINTED pixels. Tailwind v4 emits oklch(), so parsing
    // getComputedStyle().color as rgb() is confident nonsense -- and setting
    // ctx.fillStyle is NOT resolving it either: Chromium hands oklch() straight
    // back, so a probe that reads fillStyle parses "0.44 0.03 256" as RGB and
    // reports ~1:1 for legible text. fillRect, then read one pixel.
    const ratio = await page.evaluate(() => {
      const btn = [...document.querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === 'Accept')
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
    say(ratio !== null && ratio >= 4.5, `${tag}: the Accept label measures ${ratio}:1 on its own fill`,
      `${ratio}:1 is under the 4.5:1 floor. Near 1:1 means the probe read fillStyle, not a painted pixel.`)

    // The governance panel: the four words cut from the card have to be somewhere.
    await page.getByRole('button', { name: /how communities work/i }).first().click()
    await page.waitForTimeout(150)
    const expanded = await page.locator('main, body').first().innerText()
    say(/recorded/i.test(expanded) && /administrators/i.test(expanded),
      `${tag}: "How communities work" explains the admin read and what is recorded`,
      'Chris cut "recorded each time" from the card because it was not explained. This is where it is explained.')

    await page.screenshot({ path: `invite-shots/invitations-${scheme}-${vp.name}.png`, fullPage: true })
    await context.close()
  }
}

await browser.close()
console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAIL`)
process.exit(failed === 0 ? 0 : 1)
