#!/usr/bin/env node
/**
 * check:auth-session — the access token lives in memory, never in browser storage
 * (security audit F6-04).
 *
 * Civic Spaces used to keep the visitor's access token in localStorage as
 * `cs_token`, where any script on the page could copy it. It now holds the token
 * in memory (src/lib/auth.ts, ev-ui `session`) and asks the accounts API's
 * httpOnly cookie for a fresh one on load and on a 401. This drives the REAL app
 * in Chromium against a `npm run dev` server and checks that from the outside:
 *
 *   1. a token planted in storage (`cs_token`, BOTH areas), in the
 *      `#access_token=` hand-off and in the session reply leaves no token in
 *      either storage area after start-up, and `cs_token` is gone. A positive
 *      control proves the scan sees a planted token before start-up. The
 *      hand-off token is stripped from the address and never used: a token in
 *      the address is refused (audit F6-05, login CSRF).
 *   2. the same, with the token coming from the cookie (no hand-off), and the
 *      cookie's real session wins over the dev-guest fallback. Signing in from
 *      the cookie fires the slice-assignment head start (POST /assign).
 *   3. a 401 from an API call gets a fresh token from the cookie and retries once
 *      (Supabase and an ev-accounts member API). The stale token comes from the
 *      first session reply, never from the address (audit F6-05).
 *   4. a session check that answers 5xx while a token is held does NOT sign the
 *      visitor out.
 *   5. the dev-guest fallback (no session, fresh clone) is held in memory too.
 *   6. no signed-out flash: while the first session check is pending, no welcome
 *      screen and no sign-in link render.
 *   7. "Sign out" in the profile menu ends the session at the accounts API
 *      (POST /auth/logout, cookie and token sent), shows the visitor signed out
 *      with no reload, and another open tab follows within seconds.
 *   8. a sign-in that lands in one tab reaches an open signed-out tab, with no
 *      reload. Neither 7 nor 8 may put a token in the signal or in storage.
 *
 * 🔴 Why a browser and not a unit test: this repo has no test framework (see
 * CLAUDE.md), and the browser is the only place the claim can be checked
 * honestly — the claim is about what is in the PAGE's storage, and the same
 * script runs unchanged against the code before the fix (it fails there; that is
 * the fail-before proof in the F6-04 commit message).
 *
 * Every auth and member endpoint is answered by Playwright routes, so the result
 * never depends on a live session — the Supabase route glob matches the placeholder
 * host and a real project alike, so which one is configured does not matter.
 *
 * 🔴 It used to need a fresh-clone dev server as well (no `.env.local`, as in CI),
 * and section 5 was the one part that did. That made this check's COLOUR depend on
 * an untracked file: #11 was red on every local run here and green in CI from the
 * same commit, which is the shape `check:place-entry` was fixed for on 2026-11-18
 * (ef19569) and the same argument applies — a red that is real every time and
 * means nothing every time becomes a ritual, and a ritual is how the first honest
 * red gets waved through. See section 5 for what changed and what pins the half it
 * no longer drives.
 *
 * Run: npm run with-dev -- "npm run check:auth-session -- --port {port}"
 */

const arg = (flag, fallback) => {
  const i = process.argv.indexOf(flag)
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback
}
const PORT = arg('--port', '5173')
const ORIGIN = `http://localhost:${PORT}`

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

// ── Tokens ───────────────────────────────────────────────────────────────────

const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
const MEMBER_ID = '6f0e2b1c-0000-4000-8000-00000000f604'
/** A JWT-shaped token whose signature names where it was planted, so a hit says which leaked. */
const token = (where) =>
  `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url({ sub: MEMBER_ID, exp: Math.floor(Date.now() / 1000) + 3600 })}.F604-${where}`

const STORED = token('STORED')
const HANDOFF = token('HANDOFF')
const SESSION = token('SESSION')
const STALE = token('STALE')
const FRESH = token('FRESH')

// ── Harness ──────────────────────────────────────────────────────────────────

let passed = 0
let failed = 0
const reds = []
function check(run, id, label, ok, detail) {
  if (ok) {
    passed += 1
    console.log(`  PASS ${String(id).padStart(4)}  ${label}`)
  } else {
    failed += 1
    reds.push(`${run} #${id}`)
    console.log(`  FAIL ${String(id).padStart(4)}  ${label}${detail === undefined ? '' : `\n            ${detail}`}`)
  }
}

/**
 * Page-side: every value in BOTH storage areas, and the ones that hold a token.
 * A token is anything carrying the F604- marker or shaped like a JWT, so the
 * dev-guest token (which carries no marker) is caught too.
 */
function scanStorage() {
  const JWT = /eyJ[\w-]+\.[\w-]+\./
  const out = { hits: [], csToken: { local: null, session: null }, keys: 0 }
  for (const [name, area] of [['local', window.localStorage], ['session', window.sessionStorage]]) {
    for (let i = 0; i < area.length; i += 1) {
      const k = area.key(i)
      const v = area.getItem(k) ?? ''
      out.keys += 1
      if (v.includes('F604-') || JWT.test(v)) out.hits.push(`${name}:${k}`)
    }
    out.csToken[name] = area.getItem('cs_token')
  }
  return out
}

const chromium = await loadChromium()
if (!chromium) {
  console.error('Playwright not found locally or globally. It is a GLOBAL install here —')
  console.error('node_modules is the wrong place to look. See CLAUDE.md.')
  process.exit(1)
}
const browser = await chromium.launch()

/**
 * One fresh context per case. `sessionReply` answers /api/auth/session (the old
 * code called it cross-origin, so the CORS headers are there to keep the
 * fail-before run fair). Member APIs and Supabase answer 401 to the STALE token
 * and 200 to anything else.
 */
async function freshPage({ plant = false, sessionReply, sessionDelayMs = 0, restDelayMs = 0 }) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  await ctx.addCookies([{ name: 'ev_theme', value: 'dark', domain: 'localhost', path: '/' }])
  const page = await ctx.newPage()
  const log = { session: 0, member: [], supabase: [], assignAt: [], restDoneAt: [] }
  const cors = {
    'access-control-allow-origin': ORIGIN,
    'access-control-allow-credentials': 'true',
    'content-type': 'application/json',
  }
  await page.route('**/api/auth/session', async (route) => {
    log.session += 1
    if (sessionDelayMs) await new Promise((r) => setTimeout(r, sessionDelayMs))
    const { status, body } = sessionReply(log.session)
    await route.fulfill({ status, headers: cors, body: JSON.stringify(body ?? {}) })
  })
  const bearer = (route) => (route.request().headers()['authorization'] || '').replace(/^Bearer /, '')
  for (const pattern of ['**/api/essentials/representatives/me', '**/api/account/me', '**/api/compass/answers', '**/api/compass/selected-topics']) {
    await page.route(pattern, async (route) => {
      const t = bearer(route)
      log.member.push(t)
      await route.fulfill(t === STALE
        ? { status: 401, headers: cors, body: '{"error":"unauthorized"}' }
        : { status: 200, headers: cors, body: pattern.endsWith('account/me') ? '{}' : '[]' })
    })
  }
  await page.route('**/rest/v1/**', async (route) => {
    const t = bearer(route)
    log.supabase.push(t)
    if (restDelayMs) await new Promise((r) => setTimeout(r, restDelayMs))
    log.restDoneAt.push(Date.now())
    await route.fulfill(t === STALE
      ? { status: 401, headers: cors, body: '{"code":"PGRST301","message":"JWT expired"}' }
      : { status: 200, headers: cors, body: '[]' })
  })
  await page.route('**/assign', (route) => {
    if (route.request().method() === 'POST') log.assignAt.push(Date.now())
    return route.fulfill({ status: 200, headers: cors, body: '{}' })
  })

  if (plant) {
    await page.addInitScript((t) => {
      try {
        window.localStorage.setItem('cs_token', t)
        window.sessionStorage.setItem('cs_token', t)
      } catch { /* storage blocked: the control below reports it */ }
      // Positive control, taken BEFORE any app code runs.
      const JWT = /eyJ[\w-]+\.[\w-]+\./
      const hits = []
      for (const [name, area] of [['local', window.localStorage], ['session', window.sessionStorage]]) {
        for (let i = 0; i < area.length; i += 1) {
          const k = area.key(i)
          const v = area.getItem(k) ?? ''
          if (v.includes('F604-') || JWT.test(v)) hits.push(`${name}:${k}`)
        }
      }
      window.__f604pre = hits
    }, STORED)
  }
  return { ctx, page, log }
}

const signedIn = (page) => page.locator('button[aria-label="Profile menu"]')

async function settle(page) {
  try {
    await signedIn(page).waitFor({ timeout: 20000 })
  } catch { /* reported by the caller */ }
  await page.waitForTimeout(3000)
}

// ── 1. Planted everywhere, hand-off path ─────────────────────────────────────
{
  const run = 'hand-off'
  console.log(`\n── 1. TOKEN PLANTED IN STORAGE, HAND-OFF AND SESSION REPLY ${'─'.repeat(10)}`)
  const { ctx, page, log } = await freshPage({ plant: true, sessionReply: () => ({ status: 200, body: { access_token: SESSION } }) })
  await page.goto(`${ORIGIN}/#access_token=${HANDOFF}`, { waitUntil: 'domcontentloaded' })
  await settle(page)
  const pre = await page.evaluate(() => window.__f604pre)
  const scan = await page.evaluate(scanStorage)
  const url = page.url()
  check(run, 'C1', 'control: before start-up the scan sees the planted cs_token in BOTH areas',
    Array.isArray(pre) && pre.includes('local:cs_token') && pre.includes('session:cs_token'), `pre=${JSON.stringify(pre)}`)
  check(run, 1, 'after start-up no value in either storage area holds a token',
    scan.hits.length === 0, `hits=${JSON.stringify(scan.hits)} (of ${scan.keys} keys)`)
  check(run, 2, 'the old cs_token key is gone from both areas',
    scan.csToken.local === null && scan.csToken.session === null, JSON.stringify(scan.csToken))
  check(run, 3, 'the hand-off token is taken out of the address bar, and the visitor is signed in (by the cookie)',
    !url.includes('access_token') && (await signedIn(page).count()) === 1, `url=${url}`)
  const presented = [...log.member, ...log.supabase]
  check(run, '3b', 'the hand-off token is REFUSED: no API ever sees it, the cookie\'s token is used instead (audit F6-05)',
    !presented.includes(HANDOFF) && presented.includes(SESSION),
    `presented=${JSON.stringify(presented.map((t) => t.slice(-12)))}`)
  await ctx.close()
}

// ── 2. Planted, cookie path; real session beats dev-guest ────────────────────
{
  const run = 'cookie'
  console.log(`\n── 2. TOKEN FROM THE COOKIE (NO HAND-OFF) ${'─'.repeat(27)}`)
  // Supabase answers late, so useEnsureSlices (which assigns once the empty
  // membership answer arrives) cannot be the one that POSTs /assign first.
  const { ctx, page, log } = await freshPage({ plant: true, sessionReply: () => ({ status: 200, body: { access_token: SESSION } }), restDelayMs: 4000 })
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded' })
  await settle(page)
  const scan = await page.evaluate(scanStorage)
  check(run, 4, 'the session check ran and no storage value holds a token afterwards',
    log.session >= 1 && scan.hits.length === 0 && scan.csToken.local === null && scan.csToken.session === null,
    `sessionCalls=${log.session} hits=${JSON.stringify(scan.hits)} csToken=${JSON.stringify(scan.csToken)}`)
  check(run, 5, 'the real session wins over dev-guest: member APIs are called with the cookie\'s token',
    log.member.includes(SESSION) || log.supabase.includes(SESSION),
    `member=${JSON.stringify(log.member.map((t) => t.slice(-12)))} supabase=${JSON.stringify(log.supabase.map((t) => t.slice(-12)))}`)
  // The head start fires at sign-in; the self-heal only after Supabase answers.
  check(run, '5b', 'signing in from the cookie fires the slice-assignment head start (POST /assign before any Supabase answer)',
    log.assignAt.length >= 1 && (log.restDoneAt.length === 0 || log.assignAt[0] < Math.min(...log.restDoneAt)),
    `assignPosts=${log.assignAt.length} firstAssign-firstRestAnswer=${log.assignAt.length && log.restDoneAt.length ? log.assignAt[0] - Math.min(...log.restDoneAt) : 'n/a'}ms`)
  await ctx.close()
}

// ── 3. A 401 refreshes and retries once ──────────────────────────────────────
{
  const run = '401-retry'
  console.log(`\n── 3. A 401 GETS A FRESH TOKEN FROM THE COOKIE AND RETRIES ${'─'.repeat(10)}`)
  // The first session check hands out a token the APIs then refuse; the next
  // one hands out a good one.
  const { ctx, page, log } = await freshPage({
    sessionReply: (n) => ({ status: 200, body: { access_token: n === 1 ? STALE : FRESH } }),
  })
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded' })
  await settle(page)
  const sbStale = log.supabase.indexOf(STALE)
  const sbFresh = log.supabase.indexOf(FRESH)
  const mStale = log.member.indexOf(STALE)
  const mFresh = log.member.indexOf(FRESH)
  check(run, 6, 'Supabase: a request refused with the stale token is retried with the fresh one',
    sbStale > -1 && sbFresh > sbStale && log.session >= 1,
    `supabase=${JSON.stringify(log.supabase.map((t) => t.slice(-10)))} sessionCalls=${log.session}`)
  check(run, 7, 'ev-accounts member API: the same',
    mStale > -1 && mFresh > mStale,
    `member=${JSON.stringify(log.member.map((t) => t.slice(-10)))}`)
  check(run, 8, 'the visitor is still signed in', (await signedIn(page).count()) === 1)
  await ctx.close()
}

// ── 4. A 5xx session check never signs anyone out ────────────────────────────
{
  const run = '5xx'
  console.log(`\n── 4. A FAILED SESSION CHECK (503) KEEPS THE VISITOR SIGNED IN ${'─'.repeat(6)}`)
  // Signed in by the first session check; every later one fails.
  const { ctx, page, log } = await freshPage({
    sessionReply: (n) => (n === 1 ? { status: 200, body: { access_token: STALE } } : { status: 503, body: { error: 'down' } }),
  })
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded' })
  await settle(page)
  await page.waitForTimeout(2500) // the session check retries once after 1s
  const welcome = await page.locator('[data-welcome-screen]').count()
  check(run, 9, 'the session check was asked again (a 401 while holding a token) and answered 503',
    log.session >= 2, `sessionCalls=${log.session}`)
  check(run, 10, 'still signed in, no welcome screen, and the token was kept (still presented)',
    (await signedIn(page).count()) === 1 && welcome === 0 && log.supabase.filter((t) => t === STALE).length >= 2,
    `welcome=${welcome} supabase=${JSON.stringify(log.supabase.map((t) => t.slice(-10)))}`)
  await ctx.close()
}

// ── 5. Dev-guest is memory-only too ──────────────────────────────────────────
/**
 * 🔴 REACHED BY `?dev=1`, NOT BY AN ABSENT `.env.local`, AND THE SWAP IS THE
 * POINT OF THIS COMMENT.
 *
 * `wantsDevGuest()` (src/lib/auth.ts) is one OR with two arms — `?dev=1` in the
 * query, or no `VITE_SUPABASE_URL` at all — and both arms fall into the SAME two
 * lines, `session.set(createDevFallbackToken())` then `publish(DEV_GUEST_ID)`,
 * after the cookie has already lost. Same token, same holder, same storage
 * claim; the arms differ only in which operand was true.
 *
 * This case used to take the second arm, by navigating to a bare `/`. That made
 * it the one assertion in this file whose answer depended on whether the person
 * running it had a `.env.local`: with one, `VITE_SUPABASE_URL` is set, the arm is
 * false, a 401 from the session check signs the visitor out, and #11 reads
 * `signedIn: 0` and goes red. Measured 2026-12-13 by running this tree twice,
 * once with the variable blanked: 26 PASS / 0 FAIL against 25 PASS / 1 FAIL.
 *
 * 🔴 WHAT THE SWAP COSTS, AND WHAT PAYS IT BACK. In CI the old navigation proved
 * something this one does not: that the fresh-clone arm itself still works, which
 * is the whole of local dev on a clone with no `.env`. Driving `?dev=1` cannot see
 * that arm being deleted. So it is pinned by TEXT instead, in #11b below — the
 * same device `check:place-resolve` 53 uses for the three-leg county order, and
 * for the same reason: the predicate is not importable into a guard that drives a
 * browser, and the claim is worth more than the inconvenience.
 */
{
  const run = 'dev-guest'
  console.log(`\n── 5. NO SESSION: DEV-GUEST, IN MEMORY ONLY ${'─'.repeat(25)}`)
  const { ctx, page } = await freshPage({ sessionReply: () => ({ status: 401, body: { error: 'no session' } }) })
  await page.goto(`${ORIGIN}/?dev=1`, { waitUntil: 'domcontentloaded' })
  await settle(page)
  const scan = await page.evaluate(scanStorage)
  check(run, 11, 'signed in as dev-guest after a 401 from the cookie, and no storage value holds its token',
    (await signedIn(page).count()) === 1 && scan.hits.length === 0 && scan.csToken.local === null,
    `hits=${JSON.stringify(scan.hits)} csToken=${JSON.stringify(scan.csToken)}`)
  await ctx.close()

  // ── 11b  The arm this case no longer drives ────────────────────────────────
  //
  // A source-text assertion, and a deliberately narrow one: it says the
  // fresh-clone arm is still IN `wantsDevGuest`, not that it works. What it
  // catches is the arm being dropped — after which a clone with no `.env` stops
  // signing anyone in, every fixture surface goes dark, and nothing else in this
  // repo would notice, because every guard that could is driven with `?dev=1`.
  const { readFile } = await import('node:fs/promises')
  const authSrc = await readFile(new URL('../src/lib/auth.ts', import.meta.url), 'utf8')
  const from = authSrc.indexOf('function wantsDevGuest')
  const body = from === -1 ? '' : authSrc.slice(from, authSrc.indexOf('\n}', from) + 2)
  check(run, '11b', 'wantsDevGuest still has BOTH arms: `?dev=1` and an absent VITE_SUPABASE_URL',
    /\.get\('dev'\)\s*===\s*'1'/.test(body) && /!import\.meta\.env\.VITE_SUPABASE_URL/.test(body),
    `wantsDevGuest=${JSON.stringify(body)}` +
      '\n            #11 above drives the `?dev=1` arm only, so this is the only thing watching the' +
      '\n            other one. If the predicate moved or was renamed, fix this assertion — do not' +
      '\n            delete it: a fresh clone with no `.env` signs in through that arm and nothing' +
      '\n            else here would go red if it stopped.')
}

// ── 6. No signed-out flash ───────────────────────────────────────────────────
{
  const run = 'no-flash'
  console.log(`\n── 6. NO SIGNED-OUT UI WHILE THE FIRST CHECK IS PENDING ${'─'.repeat(13)}`)
  const { ctx, page } = await freshPage({ sessionReply: () => ({ status: 200, body: { access_token: SESSION } }), sessionDelayMs: 1500 })
  await page.addInitScript(() => {
    window.__f604flash = []
    const look = () => {
      if (document.querySelector('[data-welcome-screen]')) window.__f604flash.push('welcome')
      for (const a of document.querySelectorAll('a[href]')) {
        const h = a.getAttribute('href') || ''
        if (/\/login\b|\/dev-sign-in/.test(h) && a.offsetParent !== null) window.__f604flash.push(`link:${h.slice(0, 40)}`)
      }
    }
    new MutationObserver(look).observe(document, { childList: true, subtree: true })
  })
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded' })
  await settle(page)
  const flash = await page.evaluate(() => [...new Set(window.__f604flash)])
  check(run, 12, 'nothing signed-out rendered before the visitor was signed in',
    flash.length === 0 && (await signedIn(page).count()) === 1, `flash=${JSON.stringify(flash)}`)
  await ctx.close()
}

// ── 7 + 8. Sign-out, and two open tabs ───────────────────────────────────────
/**
 * Two tabs of one browser (one context, so they share BroadcastChannel and
 * localStorage, as real tabs do). The session cookie is a variable here:
 * /api/auth/logout turns it off, and the test turns it on to stand for a
 * sign-in finished on the accounts site. Each tab's session checks are counted
 * separately, so "the other tab asked again" is measured, not inferred.
 *
 * Every message either tab posts on a BroadcastChannel, and every value written
 * to storage, is recorded from before app code runs: the signal may carry
 * "signed in / signed out" and nothing else — never a token.
 */
async function twoTabs() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  // Stands in for the httpOnly session cookie, so the logout request can be
  // checked for carrying it (credentials: 'include').
  await ctx.addCookies([
    { name: 'ev_theme', value: 'dark', domain: 'localhost', path: '/' },
    { name: 'ev_session', value: 'F604-COOKIE', domain: 'localhost', path: '/', httpOnly: true },
  ])
  const state = { cookie: true, logout: [], sessionBy: new Map() }
  const cors = {
    'access-control-allow-origin': ORIGIN,
    'access-control-allow-credentials': 'true',
    'content-type': 'application/json',
  }
  const tabOf = (route) => {
    try {
      return route.request().frame().page()
    } catch {
      return null
    }
  }
  await ctx.route('**/api/auth/session', async (route) => {
    const tab = tabOf(route)
    state.sessionBy.set(tab, (state.sessionBy.get(tab) ?? 0) + 1)
    await route.fulfill(state.cookie
      ? { status: 200, headers: cors, body: JSON.stringify({ access_token: SESSION }) }
      : { status: 401, headers: cors, body: '{"error":"no session"}' })
  })
  await ctx.route('**/api/auth/logout', async (route) => {
    const req = route.request()
    state.logout.push({ method: req.method(), cookie: req.headers()['cookie'] ?? '', auth: req.headers()['authorization'] ?? '' })
    state.cookie = false
    await route.fulfill({ status: 200, headers: cors, body: '{"message":"Logged out"}' })
  })
  for (const pattern of ['**/api/essentials/**', '**/api/account/**', '**/api/compass/**', '**/rest/v1/**']) {
    await ctx.route(pattern, (route) =>
      route.fulfill({ status: 200, headers: cors, body: route.request().url().endsWith('account/me') ? '{}' : '[]' }))
  }
  await ctx.route('**/assign', (route) => route.fulfill({ status: 200, headers: cors, body: '{}' }))
  await ctx.addInitScript(() => {
    window.__f604sent = []
    if (typeof BroadcastChannel === 'function') {
      const post = BroadcastChannel.prototype.postMessage
      BroadcastChannel.prototype.postMessage = function (msg) {
        window.__f604sent.push(JSON.stringify(msg) ?? String(msg))
        return post.call(this, msg)
      }
    }
    const setItem = Storage.prototype.setItem
    Storage.prototype.setItem = function (k, v) {
      window.__f604sent.push(`storage:${k}=${v}`)
      return setItem.call(this, k, v)
    }
  })
  const a = await ctx.newPage()
  const b = await ctx.newPage()
  return { ctx, a, b, state }
}

const signedOut = (page) => page.locator('button[aria-label="Account"]')
async function waitFor(locator, ms) {
  try {
    await locator.first().waitFor({ timeout: ms })
    return true
  } catch {
    return false
  }
}
async function openMenu(page) {
  await page.locator('button[aria-label="Profile menu"], button[aria-label="Account"]').first().click()
}
const leaked = (sent) => sent.filter((m) => m.includes('F604-') || /eyJ[\w-]+\.[\w-]+\./.test(m))

{
  const run = 'sign-out'
  console.log(`\n── 7. SIGN OUT, AND THE OTHER OPEN TAB FOLLOWS ${'─'.repeat(22)}`)
  const { ctx, a, b, state } = await twoTabs()
  await a.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded' })
  await b.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded' })
  await settle(a)
  await settle(b)
  check(run, 'C2', 'control: both tabs start signed in from the cookie',
    (await signedIn(a).count()) === 1 && (await signedIn(b).count()) === 1)

  await openMenu(a)
  const button = a.getByRole('button', { name: 'Sign out' })
  const offered = await waitFor(button, 3000)
  check(run, 13, 'the profile menu offers "Sign out" to a signed-in visitor', offered)
  const bBefore = state.sessionBy.get(b) ?? 0
  if (offered) await button.click()
  const aOut = await waitFor(signedOut(a), 5000)
  check(run, 14, 'sign-out asks the accounts API to end the session: POST /auth/logout, carrying the cookie and the token',
    state.logout.length === 1 && state.logout[0].method === 'POST' &&
      state.logout[0].cookie.includes('ev_session=F604-COOKIE') && state.logout[0].auth === `Bearer ${SESSION}`,
    JSON.stringify(state.logout))
  check(run, 15, 'this tab shows the signed-out visitor at once, with no reload',
    aOut && (await signedIn(a).count()) === 0)
  const bOut = await waitFor(signedOut(b), 5000)
  check(run, 16, 'the OTHER open tab asks the cookie again and shows signed out within seconds (not on its 60s poll)',
    bOut && (state.sessionBy.get(b) ?? 0) > bBefore,
    `tabB signedOut=${bOut} tabB sessionCalls ${bBefore} → ${state.sessionBy.get(b) ?? 0}`)
  await openMenu(a)
  check(run, 17, 'after sign-out the menu offers "Log in" again',
    await waitFor(a.getByRole('link', { name: 'Log in' }), 3000))
  const sent = [...(await a.evaluate(() => window.__f604sent)), ...(await b.evaluate(() => window.__f604sent))]
  check(run, 18, 'no signal and no stored value carries a token', leaked(sent).length === 0,
    `leaked=${JSON.stringify(leaked(sent))}`)

  // ── 8. A sign-in in one tab reaches an open signed-out tab ──
  console.log(`\n── 8. SIGN IN IN ONE TAB, AND THE OPEN SIGNED-OUT TAB FOLLOWS ${'─'.repeat(7)}`)
  const run8 = 'sign-in'
  // The visitor signs in on the accounts site and is sent back to Civic Spaces
  // in tab A — here: the cookie comes back, and tab A loads again.
  state.cookie = true
  const bBefore8 = state.sessionBy.get(b) ?? 0
  const bWasOut = (await signedOut(b).count()) === 1
  await a.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded' })
  await settle(a)
  check(run8, 'C3', 'control: tab B was signed out before the sign-in, and tab A is signed in after it',
    bWasOut && (await signedIn(a).count()) === 1)
  const bIn = await waitFor(signedIn(b), 5000)
  check(run8, 19, 'the open signed-out tab B asks the cookie again and shows signed in, with no reload',
    bIn && (state.sessionBy.get(b) ?? 0) > bBefore8,
    `tabB signedIn=${bIn} tabB sessionCalls ${bBefore8} → ${state.sessionBy.get(b) ?? 0}`)
  const sent8 = [...(await a.evaluate(() => window.__f604sent)), ...(await b.evaluate(() => window.__f604sent))]
  check(run8, 20, 'no signal and no stored value carries a token', leaked(sent8).length === 0,
    `leaked=${JSON.stringify(leaked(sent8))}`)
  const scanA = await a.evaluate(scanStorage)
  const scanB = await b.evaluate(scanStorage)
  check(run8, 21, 'neither tab holds a token in storage', scanA.hits.length === 0 && scanB.hits.length === 0,
    `A=${JSON.stringify(scanA.hits)} B=${JSON.stringify(scanB.hits)}`)
  await ctx.close()
}

await browser.close()

console.log(`\n${passed} PASS / ${failed} FAIL${reds.length ? `  (${reds.join(', ')})` : ''}`)
process.exit(failed ? 1 : 0)
