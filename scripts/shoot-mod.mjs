#!/usr/bin/env node
/**
 * Shoots the moderation harness four ways per case — light/dark x desktop/mobile
 * — and measures the contrast of every piece of text in it.
 *
 * 🔴 WHY A HARNESS AND NOT THE APP. `ModeratorQueue` is mounted behind
 * `useIsModerator`, which reads `civic_spaces.moderators`: reaching it by
 * clicking needs `.env.local`, a real session and a row naming that account.
 * `InformUpgradePrompt` opens on an Inform-tier compose attempt, and tier comes
 * from `connected_profiles`, which the dev-guest id has no row in. See
 * src/dev/ModHarness.tsx.
 *
 * 🔴 CONTRAST IS RESOLVED THROUGH THE CANVAS, NEVER BY PARSING. Tailwind v4
 * emits `oklch()`, and Chromium hands an `oklch()` string straight back out of
 * `ctx.fillStyle` — so a probe that READS fillStyle parses `0.446 0.03 256.802`
 * as if it were RGB and reports ~1:1 for perfectly legible text. The colour is
 * resolved by `fillRect` + `getImageData`.
 *
 * 🔴 AND TRANSPARENCY IS DETECTED, NOT ASSUMED. A themed ancestor's background
 * can be `oklch(...)`, `rgba(0,0,0,0)` or a `/10` tint, and treating any of them
 * as opaque silently measures against black — which inflates a dark-mode ratio
 * and reads exactly like a pass. Each colour is painted over magenta AND over
 * green: identical results mean opaque, different ones mean it must be
 * composited onto what is behind it. The background of a node is the whole
 * ancestor chain composited from the page down.
 *
 *   npm run with-dev -- "npm run shoot:mod -- --port {port}"
 *   node scripts/shoot-mod.mjs [--port 5173] [--out mod-shots]
 *
 * Requires Playwright (global install is fine — it is not a dependency here).
 * A clean run only proves the measurements ran. LOOK AT THE IMAGES.
 */
import { mkdirSync } from 'node:fs'

const arg = (flag, fallback) => {
  const i = process.argv.indexOf(flag)
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback
}

const PORT = arg('--port', '5173')
const OUT = arg('--out', 'mod-shots')
const base = `http://localhost:${PORT}/mod-harness.html`

/** Playwright is global here, and ESM will not find a global package on its own. */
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
  console.error('Playwright not found locally or globally:  npm i -g playwright')
  process.exit(1)
}

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
]

/**
 * What to measure, per case. `sel` is resolved with querySelector and the text
 * colour read off it; the background is its own ancestor chain. A floor of 4.5
 * is AA for body text, 3.0 for large text and for a graphic that carries
 * meaning (WCAG 1.4.11).
 */
const PROBES = {
  queue: [
    ['heading', 'h2', 4.5],
    ['count pill', '[data-probe="count"]', 4.5],
    ['category select', 'select', 4.5],
    ['close icon', '[aria-label="Close moderation queue"]', 3.0],
    ['nav counter', '[data-probe="nav"] > span', 4.5],
    ['prev button', '[aria-label="Previous item"]', 4.5],
    ['item title', '[data-probe="card"] p.font-semibold', 4.5],
    ['item body', '[data-probe="card"] p.text-sm', 4.5],
    ['item byline', '[data-probe="card"] p.text-xs', 4.5],
    ['type chip', '[data-probe="card"] span', 4.5],
    ['priority pill', '[data-probe="meta"] > span:nth-child(1)', 4.5],
    ['flag count', '[data-probe="meta"] > span:nth-child(2)', 4.5],
    ['category chip', '[data-probe="meta"] > span:nth-child(3)', 4.5],
    ['first flagged', '[data-probe="meta"] > span:last-child', 4.5],
    ['Remove label', '[data-probe="actions"] > button:nth-child(1)', 4.5],
    ['Dismiss label', '[data-probe="actions"] > button:nth-child(2)', 4.5],
    ['Warn label', '[data-probe="actions"] > button:nth-child(3)', 4.5],
    ['Suspend label', '[data-probe="actions"] > button:nth-child(4)', 4.5],
  ],
  // 🔴 THE SECOND ITEM TYPE, LOOKED AT RATHER THAN ASSUMED (plan 3 §8.4). An
  //    appeal is an item in THIS queue beside a flag, and the queue it lands in
  //    is the only surface a platform moderator who is not a super-admin gets.
  //    It renders a different card (no body -- the post was removed) and a
  //    different action bar, and both arms were invisible to a fixture set of
  //    flags only.
  'queue-appeal': [
    ['heading', 'h2', 4.5],
    ['community label', '[data-probe="community"]', 4.5],
    ['appeal sentence', '[data-probe="card"] p.text-sm', 4.5],
    ['appellant statement', '[data-probe="card"] p.italic', 4.5],
    ['type chip', '[data-probe="card"] span', 4.5],
  ],
  // 🔴 THE OTHER APPEAL, AND THE ONE WITH EVIDENCE BEHIND IT (20-03). The case
  //    above is a MEMBER removal: nothing to read, and the control must not be
  //    there. This one is a POST removal, where a platform moderator may read
  //    the removed post once, on purpose, and the community is told. Shot AFTER
  //    the press, so the picture carries the thing the decision is made from.
  // The same card BEFORE the press: the control is only on screen until it is
  // used, so without its own case its colours are never measured — a text
  // button that fails AA for the whole of its visible life, in a run that calls
  // itself four-way.
  'queue-appeal-unread': [
    ['read control', '[data-testid="appeal-read"]', 4.5],
    ['read note', '[data-testid="appeal-read-note"]', 4.5],
  ],
  'queue-appeal-post': [
    ['heading', 'h2', 4.5],
    ['appeal sentence', '[data-probe="card"] p.text-sm', 4.5],
    ['read note', '[data-testid="appeal-read-note"]', 4.5],
    ['evidence heading', '[data-testid="appeal-evidence"] p.font-semibold', 4.5],
    ['evidence body', '[data-testid="appeal-evidence"] p.whitespace-pre-wrap', 4.5],
  ],
  'queue-empty': [
    ['heading', 'h2', 4.5],
    ['empty sentence', '[data-probe="empty"] p', 4.5],
    ['empty icon', '[data-probe="empty"]', 3.0],
  ],
  upgrade: [
    ['heading', 'h3', 4.5],
    ['body copy', 'p.text-sm', 4.5],
    ['CTA label', 'a[href^="https://accounts"]', 4.5],
    ['Not now', 'button', 4.5],
  ],
}

/**
 * Tags the nodes PROBES addresses. Most of this component ships no test ids —
 * adding them for a screenshot script would put harness scaffolding in the
 * product — so the harness page labels them from outside, by structure, once
 * the DOM is up.
 *
 * ⚠ THE 20-03 EVIDENCE CONTROL IS THE EXCEPTION, and it is deliberate. A
 *   structural selector finds whatever is now in its neighbour's place and goes
 *   on passing under the old name; for a control whose whole subject is "is this
 *   here or not", on BOTH of its arms, that failure mode is the assertion
 *   itself. `appeal-read`, `appeal-read-note` and `appeal-evidence` are named in
 *   the product for that reason.
 */
const TAG = () => {
  const panel = document.querySelector('.fixed.inset-0')
  if (!panel) return
  const body = panel.children[1]
  body?.querySelector('p.text-xs')?.setAttribute('data-probe', 'community')
  const card = body?.querySelector('.border-l-4')
  if (card) {
    card.setAttribute('data-probe', 'card')
    card.nextElementSibling?.setAttribute('data-probe', 'meta')
    card.parentElement?.firstElementChild?.setAttribute('data-probe', 'nav')
  }
  const empty = body?.querySelector('svg')?.parentElement
  if (empty && !card) empty.setAttribute('data-probe', 'empty')
  panel.querySelector('h2')?.nextElementSibling?.setAttribute('data-probe', 'count')
  const actions = panel.children[2]
  if (actions) actions.setAttribute('data-probe', 'actions')
}

/** Runs in the page. Returns { ratio, fg, bg, opaqueBg } per probe. */
const MEASURE = (probes) => {
  const cvs = document.createElement('canvas')
  cvs.width = cvs.height = 1
  const ctx = cvs.getContext('2d', { willReadFrequently: true })

  // 🔴 Never read fillStyle back — Chromium returns the oklch() string unchanged.
  const paint = (backdrop, color) => {
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = backdrop
    ctx.fillRect(0, 0, 1, 1)
    ctx.fillStyle = color
    ctx.fillRect(0, 0, 1, 1)
    const d = ctx.getImageData(0, 0, 1, 1).data
    return [d[0], d[1], d[2]]
  }

  /** Opaque iff the backdrop cannot be seen through it. */
  const isOpaque = (color) => {
    const a = paint('#ff00ff', color)
    const b = paint('#00ff00', color)
    return a[0] === b[0] && a[1] === b[1] && a[2] === b[2]
  }

  /** Composite `color` over an already-resolved rgb backdrop. */
  const over = (rgb, color) => paint(`rgb(${rgb[0]},${rgb[1]},${rgb[2]})`, color)

  /** The page's own backdrop: the canvas is white unless a color-scheme says otherwise. */
  const CANVAS = [255, 255, 255]

  const bgOf = (el) => {
    const chain = []
    for (let n = el; n; n = n.parentElement) chain.push(n)
    chain.push(document.documentElement)
    let rgb = CANVAS
    let opaqueSeen = false
    for (const n of chain.reverse()) {
      const c = getComputedStyle(n).backgroundColor
      if (!c || c === 'transparent') continue
      rgb = over(rgb, c)
      if (isOpaque(c)) opaqueSeen = true
    }
    return { rgb, opaqueSeen }
  }

  const lum = ([r, g, b]) => {
    const f = (v) => {
      const s = v / 255
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
    }
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
  }
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
    return (x + 0.05) / (y + 0.05)
  }

  return probes.map(([label, sel, floor]) => {
    const el = document.querySelector(sel)
    if (!el) return { label, sel, floor, missing: true }
    const bg = bgOf(el)
    const fg = over(bg.rgb, getComputedStyle(el).color)
    return {
      label,
      sel,
      floor,
      fg: `rgb(${fg.join(',')})`,
      bg: `rgb(${bg.rgb.join(',')})`,
      ratio: Math.round(ratio(fg, bg.rgb) * 100) / 100,
    }
  })
}

/**
 * 🔴 A COLOUR READ DURING A TRANSITION IS AN INTERPOLATED COLOUR, and it reads
 * exactly like a measurement. `FILLED_BUTTON` carries `transition`, so the
 * upgrade prompt's CTA measured 4.15, 4.69, 4.57 and 4.15 across four runs of an
 * unchanged component while every other probe on the page was identical to the
 * digit. One of those numbers is below AA and three are above it, so a single
 * run would have reported either a defect or a pass with equal confidence.
 *
 * So this does not sleep a guessed interval and hope: it re-reads until two
 * consecutive reads agree exactly, and fails loudly if they never do.
 */
const SETTLE_TRIES = 12
async function settled(page, probes) {
  let prev = null
  for (let i = 0; i < SETTLE_TRIES; i++) {
    const now = await page.evaluate(MEASURE, probes)
    if (prev && JSON.stringify(prev) === JSON.stringify(now)) return now
    prev = now
    await page.waitForTimeout(120)
  }
  return null
}

mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch()
let fails = 0
let missing = 0
const rows = []

for (const kase of Object.keys(PROBES)) {
  for (const theme of ['light', 'dark']) {
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        deviceScaleFactor: 2,
      })
      const page = await ctx.newPage()
      const errors = []
      page.on('pageerror', (e) => errors.push(String(e)))
      page.on('console', (m) => {
        // The browser logs the expected session 401 as a console error too.
        if (m.type() !== 'error' || /401 \(Unauthorized\)/.test(m.text())) return
        errors.push(m.text())
      })
      /*
       * `src/lib/auth.ts` asks `/api/auth/session` at module init, and the dev
       * proxy forwards that to the live accounts API — which answers 401 for a
       * page with no cookie. That is the signed-out answer, not a failure, and
       * it is the ONE expected one: anything else that 4xx/5xx is reported.
       */
      page.on('response', (r) => {
        if (r.status() >= 400 && !r.url().endsWith('/api/auth/session')) {
          errors.push(`HTTP ${r.status()} ${r.url()}`)
        }
      })

      // The harness page carries no theme bootstrap of its own; the class is the switch.
      await page.addInitScript((t) => localStorage.setItem('ev:color-scheme', t), theme)
      await page.goto(`${base}?case=${kase.startsWith('queue-appeal') ? 'queue' : kase}`, { waitUntil: 'networkidle' })
      await page.evaluate((t) => document.documentElement.classList.toggle('dark', t === 'dark'), theme)

      // 🔴 Assert the theme took rather than trusting the toggle — a four-way run
      // that silently became a two-way run looks exactly like a clean one.
      const isDark = await page.evaluate(() => document.documentElement.classList.contains('dark'))
      if (isDark !== (theme === 'dark')) {
        console.error(`${kase}/${theme}: theme did not take — ABORT`)
        process.exit(1)
      }

      // The two appeals are the last fixture items; walk to the right one
      // before tagging, so the probes resolve against that card and not the
      // first flag. 3 = the MEMBER appeal, 4 = the POST appeal.
      const APPEAL_WALK = { 'queue-appeal': 3, 'queue-appeal-unread': 4, 'queue-appeal-post': 4 }
      if (APPEAL_WALK[kase] !== undefined) {
        for (let i = 0; i < APPEAL_WALK[kase]; i += 1) {
          await page.click('[aria-label="Next item"]')
          await page.waitForTimeout(80)
        }

        /*
         * 🔴 BOTH HALVES OF ONE RULE, AND THEY LIVE IN DIFFERENT CASES. The
         * control may appear on an appeal against a POST and must not appear on
         * an appeal against a MEMBER, where there is nothing to read. A harness
         * that only ever saw the first would pass just as happily if the control
         * rendered on everything.
         */
        const wantControl = kase !== 'queue-appeal'
        const seen = await page.evaluate(() => {
          const el = document.querySelector('[data-testid="appeal-read"]')
          if (!el) return { present: false, hits: false }
          const r = el.getBoundingClientRect()
          const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
          return { present: true, hits: !!at && (at === el || el.contains(at)) }
        })
        if (seen.present !== wantControl) {
          fails++
          rows.push(
            `  FAIL     ${kase}/${theme}/${vp.name}: evidence control ` +
              `${seen.present ? 'PRESENT' : 'ABSENT'}, expected ${wantControl ? 'PRESENT' : 'ABSENT'}`,
          )
        }

        // ⚠ ONLY PRESS WHAT IS THERE. `page.click` on a selector that does not
        //   exist throws out of the top level after 30s, so the run dies where
        //   it stands: no FAIL line, no later case, no summary — the suite
        //   prints one word for a file that was going to make twenty
        //   assertions. The absence is already recorded above; this reports it
        //   and carries on, which is the same correction check:place-entry's
        //   run G needed on 2026-12-30.
        if (wantControl && seen.present) {
          const press = kase === 'queue-appeal-post'
          // 🔴 NOT BEFORE THE PRESS. The words must not be on the page until a
          //    moderator asks for them — an evidence block that renders on
          //    arrival is a read nobody chose and a trail row nobody meant.
          const EVIDENCE = 'counted spaces on the same four streets'
          const before = await page.evaluate((t) => document.body.innerText.includes(t), EVIDENCE)
          if (before || !seen.hits) {
            fails++
            rows.push(
              `  FAIL     ${kase}/${theme}/${vp.name}: ` +
                `${before ? 'the removed post was on screen BEFORE the press' : ''}` +
                `${!seen.hits ? ' the control does not hit-test to itself' : ''}`,
            )
          }

          // `queue-appeal-unread` stops here ON PURPOSE: its whole subject is
          // the card as a moderator first meets it, control unpressed.
          if (press) {
            await page.click('[data-testid="appeal-read"]')
            await page.waitForSelector('[data-testid="appeal-evidence"]', { timeout: 5000 }).catch(() => {})
            const after = await page.evaluate((t) => {
              const block = document.querySelector('[data-testid="appeal-evidence"]')
              return {
                // 🔴 IN THE BLOCK, not merely on the page. Spec §5 wants the
                //    evidence visibly apart from the argument about it; text
                //    found anywhere in body.innerText would pass with the post
                //    rendered inside the appellant's own quotation.
                inBlock: !!block && (block.innerText || '').includes(t),
                // 🔴 AND REACHABLE WITHOUT A MOUSE. Replacing the button with
                //    the block drops focus to <body>, so a keyboard or
                //    screen-reader moderator presses "Read the removed post",
                //    hears nothing, and has to tab from the top of a full-screen
                //    modal to find the evidence they just logged a trail row to
                //    obtain.
                focused: !!block && !!document.activeElement && block.contains(document.activeElement),
                live: block?.getAttribute('aria-live') ?? null,
              }
            }, EVIDENCE)
            if (!after.inBlock || !after.focused || after.live !== 'polite') {
              fails++
              rows.push(
                `  FAIL     ${kase}/${theme}/${vp.name}: after the press — ` +
                  `inBlock=${after.inBlock} focused=${after.focused} aria-live=${after.live}`,
              )
            }
          }
        }
      }

      await page.evaluate(TAG)

      /*
       * 🔴 SETTLE BEFORE THE SHOT, NOT AFTER. `transition-colors` is on the
       * action bar's buttons too, so the first version of this script shot the
       * page mid-animation: the PNG showed Dismiss as a LIGHT slab in dark mode
       * while the measurement beside it correctly read gray-100 on gray-700. The
       * picture and the number disagreed, and the picture is the one a reviewer
       * believes.
       */
      const measured = await settled(page, PROBES[kase])
      if (!measured) {
        fails++
        rows.push(`  UNSTABLE ${kase}/${theme}/${vp.name}: colours still moving after ${SETTLE_TRIES} reads`)
        await ctx.close()
        continue
      }
      await page.screenshot({ path: `${OUT}/${kase}-${theme}-${vp.name}.png` })

      if (vp.name === 'desktop') {
        for (const m of measured) {
          if (m.missing) {
            missing++
            rows.push(`  MISSING  ${kase}/${theme}  ${m.label}  (${m.sel})`)
            continue
          }
          const bad = m.ratio < m.floor
          if (bad) fails++
          rows.push(
            `  ${bad ? 'FAIL' : 'ok  '}     ${kase}/${theme}  ${m.label.padEnd(16)} ` +
              `${String(m.ratio).padStart(6)}:1  (floor ${m.floor})  fg ${m.fg} on ${m.bg}`,
          )
        }
      }

      if (errors.length) {
        fails++
        rows.push(`  ERRORS   ${kase}/${theme}/${vp.name}: ${errors.join(' | ')}`)
      }
      await ctx.close()
    }
  }
}
await browser.close()

console.log(rows.join('\n'))
console.log(`\nWrote ${Object.keys(PROBES).length * 4} screenshots to ${OUT}/.`)
console.log(`${fails} below floor, ${missing} probes found nothing.`)
console.log('NOW LOOK AT THE IMAGES — a measurement only proves the pixels it sampled.')
process.exit(fails + missing > 0 ? 1 : 0)
