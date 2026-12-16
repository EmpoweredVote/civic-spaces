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
 * 🔴 SECTION 4 is the OTHER input to the same door, added 2026-12-13: a suspended
 * `is_suspended` on our profile mirror, which is now a third argument to `writeGate`
 * rather than three different treatments at three call sites. It carries its own
 * active-arm control and its own warning about what it does not prove. Read it there.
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

/**
 * 🔴 LOCAL FIRST, THEN THE GLOBAL ROOT — and this guard got it wrong until
 * 2026-12-14, which is the whole reason its first CI run was red.
 *
 * Playwright is not a dependency of this repo; locally it is a GLOBAL install, so
 * `npm root -g` is the right place to look and was the only place this looked. CI
 * does it the other way round: `guards.yml` runs `npm i --no-save playwright` into
 * the LOCAL `node_modules`, deliberately, so the repo keeps no dependency on it.
 * The global root on a runner therefore holds no playwright, and this threw
 * ERR_MODULE_NOT_FOUND before a single assertion ran — 40s of a job that looked
 * like a guard failure and was a resolver bug.
 *
 * The four guards already in CI have always had this order. This one had never run
 * anywhere but a machine where the global install exists, so nothing could tell.
 *
 * The global package is CommonJS, so the namespace exposes chromium under
 * `default`: read BOTH, or this silently yields undefined.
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

let fails = 0, n = 0
const ok = (label, cond, detail) => {
  n++
  if (cond) console.log(`PASS ${String(n).padStart(3)}  ${label}`)
  else { fails++; console.log(`FAIL ${String(n).padStart(3)}  ${label}${detail ? `\n           ${detail}` : ''}`) }
}

const chromium = await loadChromium()
// 🔴 Say which thing is missing. `chromium.launch()` on a null hands the reader a
// bare "cannot read properties of null", which reads like a Playwright crash and
// sent the first CI run's diagnosis down the wrong path for a minute.
if (!chromium) {
  console.error('could not load Playwright — tried the local `playwright` specifier, then `npm root -g`.')
  console.error('locally: npm i -g playwright. In CI: see the npm i --no-save step in guards.yml.')
  process.exit(1)
}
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

// ── 4. The OTHER input to the same door: a suspended mirror ──────────────────
/**
 * 🔴 WHAT THIS IS EVIDENCE OF, STATED BEFORE THE ASSERTIONS, because the
 * temptation to over-read it is exactly what this file's header warns about.
 *
 * It proves the WIRE: that `useProfile`'s `is_suspended` reaches `writeGate` in
 * AppShell and shuts the same generic door on the feed and on the thread. It is
 * NOT evidence of an end-to-end suspension. The real chain is ev-accounts writing
 * `connect.connected_profiles`, our mirror being written after it, and RLS
 * refusing the write; this intercepts our own profile requests and hands the shell
 * a `true`.
 *
 * 🔴 TWO requests since 2026-12-16 (audit D4-06, ev-accounts CA_0749 / CA_0750):
 * `useProfile` reads the row's public columns from `connected_profiles` and the
 * viewer's standing from the `my_profile_standing` RPC, because a signed-in member
 * may no longer read `is_suspended` from the table, own row included. The standing
 * is intercepted on the RPC, and the arm asserts BOTH were requested: an intercept
 * on the table alone would now hand the shell nothing it reads, and the suspended
 * arm would fail for a reason that says nothing about the gate. The rest of that chain is another team's and is covered in
 * docs/HANDOFF-suspension-gate-2026-12-13.md. Do not let a green here be written
 * down as "suspension works".
 *
 * 🔴 It had to be intercepted. `is_suspended` is false for every row in
 * production, and `MOCK_PROFILE` in devMockData.ts has NO CONSUMER — it is a dead
 * export, so dev-guest's profile is simply null and the fixture route does not
 * exist. Flipping that constant would have changed nothing on screen.
 *
 * 🔴 THE ACTIVE ARM RUNS FIRST and is load-bearing, exactly as section 2 is for
 * the refusal: every assertion in the suspended arm is satisfied just as well by
 * a build that gates everyone, and only the active arm can tell the two apart.
 *
 * 🔴 TWO WAYS, NOT FOUR, and that is deliberate rather than laziness. What is new
 * here is the INPUT PATH, which is theme- and viewport-independent; the notice's
 * own rendering is already driven four ways by sections 1 and 3 above. The two
 * chosen differ in both axes at once so a theme- or width-coupled surprise still
 * has somewhere to show up.
 *
 * Until 2026-12-13 this had three different answers and none of them this one:
 * `handleCompose` raised a toast naming suspension, the FAB beside it rendered
 * `disabled`, and the thread dropped "Write a reply" with no notice at all.
 */
for (const { scheme, device, viewport, tag } of WAYS.filter((w) => w.tag === 'dark-desktop' || w.tag === 'light-mobile')) {
  for (const suspended of [false, true]) {
    const arm = suspended ? 'suspended' : 'CONTROL active'
    const ctx = await browser.newContext({ viewport })
    await ctx.addCookies([{ name: 'ev_theme', value: scheme, domain: 'localhost', path: '/' }])
    const page = await ctx.newPage()
    let profileHits = 0
    let standingHits = 0
    // The table read: the four columns useProfile selects, and nothing CA_0750 refuses.
    await page.route('**/rest/v1/connected_profiles*', (route) => {
      profileHits += 1
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({
          user_id: 'dev-guest',
          display_name: 'Dev Guest',
          avatar_url: null,
          tier: 'connected',
        }),
      })
    })
    // The standing: one object, the shape PostgREST returns to `.maybeSingle()` on an RPC.
    await page.route('**/rest/v1/rpc/my_profile_standing*', (route) => {
      standingHits += 1
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({
          account_standing: suspended ? 'suspended' : 'active',
          is_suspended: suspended,
        }),
      })
    })
    await page.goto(`http://localhost:${PORT}/?dev=1`, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction((s) => document.documentElement.classList.contains('dark') === (s === 'dark'), scheme, { timeout: 20000 })
    await page.getByRole('tab', { name: /Conversations/ }).first().click()
    await page.waitForTimeout(2500)

    const opener = posters(page, device)
    // 🔴 Without this the whole arm is a statement about a page that never asked.
    ok(`[${tag}] ${arm}: the intercepted profile was actually requested`, profileHits > 0, `hits=${profileHits}`)
    ok(`[${tag}] ${arm}: the intercepted standing (my_profile_standing) was actually requested`, standingHits > 0, `hits=${standingHits}`)

    if (!suspended) {
      ok(`[${tag}] CONTROL active: the Post control is offered`, (await opener.count()) > 0)
      ok(`[${tag}] CONTROL active: no read-only notice anywhere`,
        (await page.locator('[data-read-only-notice]').count()) === 0)
      await ctx.close()
      continue
    }

    ok(`[${tag}] suspended feed: the Post control is GONE`, (await opener.count()) === 0)
    const feedNotice = page.locator('[data-read-only-surface="feed"]').first()
    ok(`[${tag}] suspended feed: the closed-door notice is on the feed`, (await feedNotice.count()) === 1)
    ok(`[${tag}] suspended feed: it names no reason (the generic branch)`,
      (await feedNotice.getAttribute('data-read-only-notice')) === 'unknown',
      await feedNotice.getAttribute('data-read-only-notice'))
    const feedText = (await feedNotice.innerText()).replace(/\s+/g, ' ').trim()
    // 🔴 The feed composes POSTS. This sentence said "Replying" on both surfaces
    // until 2026-12-13; see replyClosedFallbackSentence in writeAccess.ts.
    ok(`[${tag}] suspended feed: it says POSTING, not replying`,
      feedText.includes('Posting is not available here.'), feedText)
    ok(`[${tag}] suspended feed: it never says "suspended"`, !/suspend/i.test(feedText), feedText)
    await page.screenshot({ path: `${OUT}/suspended-feed-${tag}.png` })

    const headline = page.getByText('Should Congress make the expanded Child Tax Credit permanent', { exact: false }).first()
    await headline.waitFor({ state: 'visible', timeout: 30000 })
    await headline.click()
    await page.waitForTimeout(2000)
    // 🔴 NOT `[data-read-only-notice]`.first() — the feed panel stays mounted behind
    // the open thread, so the first notice in DOM order is the feed's. Same trap as
    // section 3; a positional selector here reads the wrong element and passes.
    const threadNotice = page.locator('[data-read-only-surface="thread"]')
    ok(`[${tag}] suspended thread: the notice is on the THREAD surface`,
      (await threadNotice.count()) === 1 && (await threadNotice.first().isVisible()))
    const threadText = (await threadNotice.first().innerText()).replace(/\s+/g, ' ').trim()
    ok(`[${tag}] suspended thread: it says REPLYING, not posting`,
      threadText.includes('Replying is not available here.'), threadText)
    ok(`[${tag}] suspended thread: "Write a reply" is gone`,
      (await page.getByRole('button', { name: /Write a reply/ }).count()) === 0)
    // 🔴 Scroll it into frame FIRST. `isVisible()` is true for a rendered node that
    // is below the fold, so the mobile shot of this was a picture of the headline
    // with the notice it is meant to document nowhere in it — a screenshot that
    // cannot be looked at is not evidence, and this file's whole premise is looking.
    await threadNotice.first().scrollIntoViewIfNeeded()
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${OUT}/suspended-thread-${tag}.png` })
    await ctx.close()
  }
}

await browser.close()
console.log(`\n${n} checks — ${fails === 0 ? 'ALL PASS' : fails + ' FAIL'}`)
process.exit(fails === 0 ? 0 : 1)
