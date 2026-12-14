#!/usr/bin/env node
/**
 * check-write-refusal.mjs — what the shell does when the DATABASE refuses a write.
 *
 *   npm run with-dev -- "npm run check:write-refusal -- --port {port}"
 *
 * 🔴 HAND-RUN, NOT IN CI, and that is a decision rather than an oversight. It is a
 * fifth browser guard; `Guards (browser)` is required to merge and already costs a PR
 * ~5 minutes of critical path, so adding to it is Chris's call and not a side effect of
 * writing this file. Run it by hand when you touch the write gate.
 *
 * 🔴 WHAT IT IS EVIDENCE OF: the error path, and nothing else. The 42501 is FORCED by
 * a dev-only `?refusewrites=1`. `is_suspended` is false for every row in production and
 * the gate's predicate reads `connect.connected_profiles` — another team's table, on a
 * suspend path ev-accounts declined to re-run (docs/HANDOFF-suspension-gate-2026-12-13.md).
 * So a green run here is NOT evidence that an end-to-end suspension renders correctly,
 * and nothing available to this repo is. Do not let it be written down as one.
 *
 * 🔴 THE CONTROL IS SECTION 2 AND IT IS LOAD-BEARING. Without a write that fails WITHOUT
 * a 42501 — dev-guest's own TestAccountWriteError — every assertion in sections 1 and 3
 * passes just as well against a latch that fires on any failed write at all.
 *
 * Needs Playwright (a global install is fine — see scripts/shoot-banners.mjs) and a dev
 * server. Four ways: light/dark x desktop/mobile, because the ev_theme cookie is the only
 * thing that switches the scheme here (Playwright's colorScheme option does nothing).
 */
import { mkdirSync } from 'node:fs'
const arg = (f, d) => { const i = process.argv.indexOf(f); return i > -1 && process.argv[i+1] ? process.argv[i+1] : d }
const PORT = arg('--port', '5173')
const OUT = arg('--out', 'refusal-shots')
mkdirSync(OUT, { recursive: true })

async function loadChromium() {
  const { execFileSync } = await import('node:child_process')
  const root = execFileSync('npm', ['root', '-g'], { encoding: 'utf8', shell: true }).trim()
  const { pathToFileURL } = await import('node:url'); const { join } = await import('node:path')
  const m = await import(pathToFileURL(join(root, 'playwright', 'index.js')).href)
  return m.chromium ?? m.default?.chromium
}

let fails = 0, n = 0
const ok = (label, cond, detail) => {
  n++
  if (cond) console.log(`PASS ${String(n).padStart(3)}  ${label}`)
  else { fails++; console.log(`FAIL ${String(n).padStart(3)}  ${label}${detail ? `\n           ${detail}` : ''}`) }
}

const chromium = await loadChromium()
const browser = await chromium.launch()

async function openShell(scheme, viewport, refuse) {
  const ctx = await browser.newContext({ viewport })
  await ctx.addCookies([{ name: 'ev_theme', value: scheme, domain: 'localhost', path: '/' }])
  const page = await ctx.newPage()
  await page.goto(`http://localhost:${PORT}/?dev=1${refuse ? '&refusewrites=1' : ''}`, { waitUntil: 'domcontentloaded' })
  // 🔴 Playwright's colorScheme does nothing here — the bootstrap reads ev_theme. Assert it took.
  await page.waitForFunction((s) => document.documentElement.classList.contains('dark') === (s === 'dark'), scheme, { timeout: 20000 })
  await page.getByRole('tab', { name: /Conversations/ }).first().click()
  await page.waitForTimeout(1200)
  return { ctx, page }
}

const WAYS = []
for (const scheme of ['dark', 'light']) for (const [device, viewport] of [['desktop', { width: 1440, height: 1000 }], ['mobile', { width: 390, height: 844 }]]) WAYS.push({ scheme, device, viewport, tag: `${scheme}-${device}` })

const posters = (page, device) => device === 'desktop'
  ? page.getByRole('button', { name: 'Post', exact: true })
  : page.getByRole('button', { name: 'Create new post' })

// ── 1. The feed, refused ─────────────────────────────────────────────────────
for (const { scheme, device, viewport, tag } of WAYS) {
  const { ctx, page } = await openShell(scheme, viewport, true)
  const opener = posters(page, device)
  await opener.first().waitFor({ state: 'visible', timeout: 30000 })
  ok(`[${tag}] feed: no notice before the refusal`, (await page.locator('[data-read-only-notice]').count()) === 0)

  await opener.first().click()
  const dialog = page.locator('dialog[open]')
  await dialog.waitFor({ state: 'visible', timeout: 10000 })
  await dialog.locator('input').first().fill('A refused conversation')
  await dialog.locator('textarea').first().fill('This write is forced to come back 42501, the way the suspension gate refuses one.')
  await dialog.locator('button[type="submit"]').first().click()
  const alert = dialog.locator('[role="alert"]')
  await alert.waitFor({ state: 'visible', timeout: 10000 })
  const alertText = (await alert.innerText()).replace(/\s+/g, ' ')

  ok(`[${tag}] feed: the composer stays open with the text in it`,
    (await dialog.count()) === 1 && (await dialog.locator('input').first().inputValue()) === 'A refused conversation')
  ok(`[${tag}] feed: the error names no cause and offers no sign-in`, !/suspend|sign in|signing in/i.test(alertText), alertText)
  ok(`[${tag}] feed: it does not invite another try`, !/try again/i.test(alertText), alertText)
  ok(`[${tag}] feed: the submit button stops saying "Try again"`,
    !/try again/i.test(await dialog.locator('button[type="submit"]').first().innerText()))
  await page.screenshot({ path: `${OUT}/composer-${tag}.png` })

  await dialog.getByRole('button', { name: 'Close' }).click()
  await page.waitForTimeout(400)
  const notice = page.locator('[data-read-only-notice]').first()
  ok(`[${tag}] feed: the generic read-only notice is on the feed`, (await notice.count()) === 1)
  ok(`[${tag}] feed: it names no reason (the generic branch)`,
    (await notice.getAttribute('data-read-only-notice')) === 'unknown', await notice.getAttribute('data-read-only-notice'))
  const noticeText = (await notice.innerText()).replace(/\s+/g, ' ')
  ok(`[${tag}] feed: its sentence says nothing about standing`, !/suspend|account/i.test(noticeText), noticeText)
  ok(`[${tag}] feed: it offers no control`, (await notice.locator('button, a').count()) === 0)
  ok(`[${tag}] feed: the Post control is gone`, (await opener.count()) === 0, JSON.stringify(await opener.allInnerTexts()))
  await page.screenshot({ path: `${OUT}/notice-${tag}.png` })
  await ctx.close()
}

// ── 2. THE CONTROL: a write that fails WITHOUT a 42501 ───────────────────────
//
// 🔴 Without this every assertion above passes against a latch that fires on any
// failed write at all. dev-guest's own TestAccountWriteError is the perfect negative:
// same click, same composer, a different error — the door must stay open.
for (const { scheme, device, viewport, tag } of WAYS) {
  const { ctx, page } = await openShell(scheme, viewport, false)
  const opener = posters(page, device)
  await opener.first().waitFor({ state: 'visible', timeout: 30000 })
  await opener.first().click()
  const dialog = page.locator('dialog[open]')
  await dialog.waitFor({ state: 'visible', timeout: 10000 })
  await dialog.locator('input').first().fill('A write that fails for another reason')
  await dialog.locator('textarea').first().fill('The local test account refuses before any request. Not a 42501, so not a refusal.')
  await dialog.locator('button[type="submit"]').first().click()
  const alert = dialog.locator('[role="alert"]')
  await alert.waitFor({ state: 'visible', timeout: 10000 })
  const alertText = (await alert.innerText()).replace(/\s+/g, ' ')
  ok(`[${tag}] CONTROL: the write really did fail`, /test account/i.test(alertText), alertText)
  await dialog.getByRole('button', { name: 'Close' }).click()
  await page.waitForTimeout(400)
  ok(`[${tag}] CONTROL: no notice appeared`, (await page.locator('[data-read-only-notice]').count()) === 0)
  ok(`[${tag}] CONTROL: the Post control is still there`, (await opener.count()) > 0)
  await ctx.close()
}

// ── 3. The thread, refused ───────────────────────────────────────────────────
for (const { scheme, device, viewport, tag } of WAYS) {
  const { ctx, page } = await openShell(scheme, viewport, true)
  const headline = page.getByText('Should Congress make the expanded Child Tax Credit permanent', { exact: false }).first()
  await headline.waitFor({ state: 'visible', timeout: 30000 })
  await headline.click()
  const replyOpener = page.getByRole('button', { name: /Write a reply/ })
  await replyOpener.waitFor({ state: 'visible', timeout: 20000 })
  ok(`[${tag}] thread: no notice before the refusal`, (await page.locator('[data-read-only-notice]').count()) === 0)

  await replyOpener.click()
  const replyBox = page.locator('textarea:visible').first()
  await replyBox.waitFor({ state: 'visible', timeout: 10000 })
  await replyBox.fill('A reply the database will refuse.')
  await page.getByRole('button', { name: 'Reply', exact: true }).first().click()
  const alert = page.locator('[role="alert"]').first()
  await alert.waitFor({ state: 'visible', timeout: 10000 })

  ok(`[${tag}] thread: the reply composer stays, with the text in it`,
    (await page.locator('textarea:visible').first().inputValue()) === 'A reply the database will refuse.')
  // 🔴 NOT `[data-read-only-notice]`.first(): the feed panel stays MOUNTED behind an
  // open thread (hidden with CSS, to keep its scroll and its cache), so the first
  // notice in DOM order is the feed's. A positional selector here reads the wrong
  // element and passes on it.
  const notice = page.locator('[data-read-only-surface="thread"]')
  ok(`[${tag}] thread: the notice is here too, on the thread surface`,
    (await notice.count()) === 1 && (await notice.first().isVisible()))
  ok(`[${tag}] thread: naming no reason`, (await notice.first().getAttribute('data-read-only-notice')) === 'unknown',
    await notice.first().getAttribute('data-read-only-notice'))
  ok(`[${tag}] thread: "Write a reply" is gone`, (await replyOpener.count()) === 0)
  ok(`[${tag}] thread: no reply control on any reply card`, (await page.getByRole('button', { name: 'Reply', exact: true }).count()) <= 1)
  await page.screenshot({ path: `${OUT}/thread-${tag}.png` })
  await ctx.close()
}

await browser.close()
console.log(`\n${n} checks — ${fails === 0 ? 'ALL PASS' : fails + ' FAIL'}`)
process.exit(fails === 0 ? 0 : 1)
