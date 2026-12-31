/**
 * Drives the Manage tab inside a community — Phase 20-02 plan 2, task 6.
 *
 * Run:  VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= \\
 *          npm run with-dev -- "npm run shoot:manage -- --port {port}"
 *
 * 🔴 BLANK THE TWO VITE VARS OR THIS HARNESS IS MEANINGLESS. Every fixture it
 * drives lives behind the dev-guest id, and `useAuth` only enters dev-guest mode
 * when VITE_SUPABASE_URL is UNSET. With a `.env.local` present the app renders
 * the SIGNED-OUT WELCOME SCREEN instead, and the failures read exactly like a
 * broken Manage tab: "counted 0 visible People headings", then a 30s timeout
 * waiting for a button on a page that was never the app. Measured 2026-12-30 --
 * it cost two full runs and a bisect against the base commit before the cause
 * was the environment rather than the code. Process env beats `.env.local` in
 * Vite, so nothing needs editing (and `.env.*` cannot be read by a session
 * anyway). This is the `.env.local` arm trap CLAUDE.md records for the three
 * BROWSER GUARDS; this harness is not one of them and is not run by CI, so the
 * warning lives here.
 *
 * 🔴 THE FIXTURE IS THE POINT. `MOCK_COMMUNITIES` carries EV Volunteer Team with
 * `isModerator: true` and a slice whose type is still `volunteer`, which is the
 * live A1 case (C10): the ev-accounts engine reconciles that roster on every
 * /assign, so every membership write there must be disabled and explained. The
 * other fixture community is not moderated by the dev id, which is how the
 * absence of the tab is tested rather than assumed.
 *
 * 🔴 ':visible' IN EVERY COUNT. AppShell hides inactive panels with CSS rather
 * than unmounting them, so a bare selector counts rows that are not on screen.
 *
 * 🔴 THE 51st ROSTER ROW IS THE PAGINATION ASSERTION. A 50-row fixture renders
 * identically whether paging works or not.
 */
import { execSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'

const portArg = process.argv.indexOf('--port')
const PORT = portArg > -1 ? process.argv[portArg + 1] : '5173'
const ORIGIN = `http://localhost:${PORT}`

const globalRoot = execSync('npm root -g').toString().trim()
const mod = await import(`file://${globalRoot.replace(/\\/g, '/')}/playwright/index.mjs`)
const chromium = mod.chromium ?? mod.default?.chromium

mkdirSync('manage-shots', { recursive: true })

const MODERATED = 'mock-community-ev-volunteers'   // isModerator: true, slice_type volunteer
const UNMODERATED = 'mock-community-braver-angels' // isModerator: false
// 🔴 community-typed AND moderated -- the arm that was missing. Between the two
// above, every ENABLED membership control was exercised in NO arm: the first is
// A1-disabled throughout, the second has no Manage tab at all. ALL PASS was
// silent about every control that will be used on day one.
const LIVE = 'mock-community-neighbourhood-live'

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

const open = async (context, communityId) => {
  const page = await context.newPage()
  await page.addInitScript((id) => {
    localStorage.setItem('cs_active_tab', `community:${id}`)
  }, communityId)
  await page.goto(ORIGIN, { waitUntil: 'networkidle' })
  await page.waitForTimeout(600)
  return page
}

const browser = await chromium.launch()

for (const scheme of SCHEMES) {
  for (const vp of VIEWPORTS) {
    const tag = `${scheme}/${vp.name}`
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } })
    await context.addCookies([{ name: 'ev_theme', value: scheme, domain: 'localhost', path: '/' }])

    const page = await open(context, MODERATED)

    const isDark = await page.evaluate(() => document.documentElement.classList.contains('dark'))
    say(isDark === (scheme === 'dark'), `${tag}: the page really is in ${scheme} mode`,
      `documentElement.dark = ${isDark}; the ev_theme cookie did not take.`)

    const manage = page.locator('h2:visible', { hasText: 'People' })
    say(await manage.count() === 1, `${tag}: the Manage tab renders for a moderator`,
      `counted ${await manage.count()} visible "People" headings.`)

    // 🔴 THE A1 NOTICE, AND THAT IT NAMES THE COMMUNITY FROM THE ROW.
    const notice = page.locator('[data-testid="managed-elsewhere"]:visible')
    const noticeText = (await notice.count()) ? (await notice.first().innerText()).trim() : ''
    say(
      noticeText.includes('is still managed by the accounts system') &&
        noticeText.includes('Membership here moves once that changes'),
      `${tag}: the A1 notice renders on a volunteer-typed community`,
      `got ${JSON.stringify(noticeText)} — C10: membership writes there are silently undone.`)
    say(/^\S/.test(noticeText) && !noticeText.startsWith('is still'),
      `${tag}: the A1 notice is NAMED from the row, not a bare sentence`,
      `got ${JSON.stringify(noticeText)} — the community name must be interpolated, never a literal (guard 92).`)

    // Membership writes disabled there.
    const leave = page.getByRole('button', { name: /leave this community/i })
    say(await leave.isDisabled(), `${tag}: Leave is disabled on a volunteer-typed community`,
      'C10: a removed membership is re-inserted on the member\'s next /assign.')
    const inviteBox = page.getByLabel('Search members to invite')
    say(await inviteBox.isDisabled(), `${tag}: the invite search is disabled there too`,
      'an accepted invite would be silently deleted on the invitee\'s next /assign.')

    // 🔴 51 fixtures against PAGE_LIMIT 50: one page, then a Show more.
    const firstPage = await page.locator('[data-testid="roster"]:visible > li').count()
    say(firstPage === 50, `${tag}: the roster's first page is 50 rows`,
      `counted ${firstPage}. The fixture holds 51 so that the 51st proves paging.`)

    // ⚠ SCOPED BY TESTID, NOT BY LABEL. Since plan 3 the governance panel below
    //   carries its own paged trail with its own "Show more", so a name-only
    //   locator counts two and this assertion goes red on correct code.
    const more = page.locator('[data-testid="roster-more"]:visible')
    say(await more.count() === 1, `${tag}: "Show more" offered because fetched === PAGE_LIMIT`,
      'with 51 fixtures and a limit of 50 there must be a second page.')
    if (await more.count()) {
      await more.click()
      await page.waitForTimeout(300)
      const total = await page.locator('[data-testid="roster"]:visible > li').count()
      say(total === 51, `${tag}: the second page brings the roster to 51`,
        `counted ${total}. Paging on a filtered length would have stopped at 50.`)
    }

    await page.screenshot({ path: `manage-shots/manage-${scheme}-${vp.name}.png`, fullPage: true })
    await page.close()

    // The other community: the dev id does not moderate it, so no Manage tab.
    const page2 = await open(context, UNMODERATED)
    const manage2 = await page2.locator('h2:visible', { hasText: 'People' }).count()
    say(manage2 === 0, `${tag}: no Manage tab in a community the viewer does not moderate`,
      `counted ${manage2} — the control proving the tab is gated at all.`)
    await page2.close()

    // ---- the ENABLED arm -------------------------------------------------
    const page3 = await open(context, LIVE)

    const notice3 = await page3.locator('[data-testid="managed-elsewhere"]:visible').count()
    say(notice3 === 0, `${tag}: no A1 notice on a community-typed community`,
      'the gate must not fire where membership really is ours to move.')

    const leave3 = page3.getByRole('button', { name: /leave this community/i })
    say(await leave3.isEnabled(), `${tag}: Leave is ENABLED on a community-typed community`,
      'this is the arm the first two fixtures could not reach.')

    const invite3 = page3.getByLabel('Search members to invite')
    say(await invite3.isEnabled(), `${tag}: the invite search is ENABLED there`,
      'disabled here would mean nobody can be invited to a real community.')

    // The appoint flow: the irreversibility has to be in the CONFIRM step,
    // not a tooltip (design §8.3).
    const makeMod = page3.getByRole('button', { name: /^make moderator$/i }).first()
    say(await makeMod.count() > 0, `${tag}: non-moderator members offer "Make moderator"`,
      'with 51 fixture members and 2 moderators there must be some.')
    if (await makeMod.count()) {
      await makeMod.click()
      await page3.waitForTimeout(150)
      const body3 = await page3.locator('body').innerText()
      say(/Only\s+another moderator can undo this/i.test(body3),
        `${tag}: the confirm step states the irreversibility`,
        'handing someone the keys is not something to learn about by hovering.')
      say(await page3.getByRole('button', { name: /^confirm$/i }).count() === 1,
        `${tag}: a Confirm step exists rather than a bare click`, 'appointing is one click away otherwise.')
      await page3.getByRole('button', { name: /^cancel$/i }).first().click()
    }

    // The governance panel is a MEMBER surface, not only an invite one.
    const gov = await page3.locator('h2:visible', { hasText: 'How communities work' }).count()
    say(gov === 1, `${tag}: "How communities work" renders for a member`,
      'design §8.1 lists it beside Invitations and Leave -- a member surface.')

    // ── Tombstones (plan 3 task 3) ───────────────────────────────────
    // The community feed fixture carries all FOUR cases on purpose: visible,
    // withdrawn-by-its-author, removed-with-a-named-moderator, and removed-by-a
    // -moderator-whose-account-is-gone. The middle one is live data in
    // production (no backfill), and the last one is what a LEFT JOIN really
    // returns.
    const feedText = await page3.locator('body').innerText()

    say(/Removed by Ada Fairweather 1 \u2014 Harassment/.test(feedText),
      `${tag}: a removed post renders its actor AND its reason`,
      'the invitation card promises "Every removal is shown to members, with the reason".')

    say(/Removed by a moderator \u2014 Spam/.test(feedText),
      `${tag}: a removal whose moderator's account is gone still says something true`,
      'remover_name is a LEFT JOIN and can be NULL; a blank subject is the failure this guards.')

    say(/\[Post deleted\]/.test(feedText),
      `${tag}: an author's own withdrawal still reads "[Post deleted]"`,
      'every post soft-deleted before 2026-12-30 is this state and there is NO backfill.')

    say(!/Removed by\s+\u2014/.test(feedText) && !/Removed by\s*$/m.test(feedText),
      `${tag}: no tombstone renders a blank subject`,
      'this is the two-state reading of removed_by/reason_key, painted over live data.')

    // 🔴 The REMOVED post's words must not be on the page at all. The server
    //    blanks them; this is the half that proves nothing paints them anyway.
    say(/winter clothing drive/i.test(feedText),
      `${tag}: CONTROL -- an ordinary post's body IS on the page`,
      'if this fails the feed did not render and every assertion above is vacuous.')

    // ── History (plan 3 task 4) ─────────────────────────────────────
    // 🔴 THE MEMBER-FACING TRAIL IS ALREADY ON SCREEN before the Manage tab is
    //    touched: §8.1 lists "what has been removed and why" on the governance
    //    page, for every member, not only for moderators.
    say(/What has been removed here/i.test(feedText),
      `${tag}: the governance panel carries the removal trail`,
      'design §8.1 lists it there for MEMBERS, beside who moderates and the admin-read statement.')

    say(/removed a member \u2014 Harassment/.test(feedText),
      `${tag}: an UNNAMED removal renders "removed a member", not a gap`,
      'subject_name is NULL for a member of an anonymous-roster community; a template literal over it reads "removed null".')

    say(!/removed null/i.test(feedText) && !/removed undefined/i.test(feedText),
      `${tag}: no history entry renders null or undefined`,
      'the unnamed arm is the one that is easy to ship broken.')

    say(/An Empowered\.vote administrator read this community/.test(feedText),
      `${tag}: an admin read is stated plainly to members`,
      '§8.5: the logging is what makes the reach legitimate rather than merely available.')

    say(/Empowered\.vote reinstated a member/.test(feedText),
      `${tag}: a reversal reads as a sentence a member can follow`,
      'EV overruling a moderator is the highest-power act here and must not render as a status code.')

    // \U0001f534 THE MEMBER PANEL SITS ABOVE THE FEED and must not bury it. Measured
    //    before the cap: 51 fixture entries made the mobile page 7684px tall and
    //    every post landed below them.
    const govEntries = await page3.locator('[data-testid="community-governance"] li:visible').count()
    say(govEntries > 0 && govEntries <= 5,
      `${tag}: the member-facing trail shows a recent slice, not the whole thing (${govEntries})`,
      'a panel above the feed that renders 50 entries buries the conversation the community is for.')

    say(await page3.locator('[data-testid="history-expand"]:visible').count() === 1,
      `${tag}: ...and offers the rest on a click`,
      'the facts are the same facts; capping them without an expander would hide them.')

    const feedBelow = await page3.evaluate(() => {
      const gov = document.querySelector('[data-testid="community-governance"]')
      const article = document.querySelector('article')
      if (!gov || !article) return null
      return Math.round(article.getBoundingClientRect().top - gov.getBoundingClientRect().bottom)
    })
    say(feedBelow !== null && feedBelow < 2400,
      `${tag}: the first post is within reach of the governance panel (${feedBelow}px below it)`,
      'this is the assertion the screenshot would not have given: the page LOOKED fine in every crop.')

    // The Manage tab's three groups -- and History inside it.
    // ── Settings (plan 3 task 8) ────────────────────────────────
    const settingsTab = page3.getByRole('tab', { name: /^Settings$/ })
    say(await settingsTab.count() === 1, `${tag}: Manage has a Settings group`,
      'design §8.1: People · Settings · History, all three.')
    if (await settingsTab.count()) {
      await settingsTab.scrollIntoViewIfNeeded()
      await settingsTab.click()
      await page3.waitForTimeout(250)
      const s = await page3.locator('body').innerText()
      // 🔴 THE TWO SETTINGS ARE TWO QUESTIONS and must not read as one control.
      say(/Who can see who is here/i.test(s) && /show this community on their profile/i.test(s),
        `${tag}: both settings are present and separate`,
        'roster_visibility is INWARD and allow_member_display is OUTWARD; one control for both would be wrong for every community that wants one and not the other.')
      // 🔴 The sentence that stops a moderator assuming a flip rewrites the past.
      say(/does not change the past/i.test(s),
        `${tag}: changing the roster setting says it does not rewrite the past`,
        'a member removed while the list was private stays unnamed forever; without this a moderator could reasonably assume either answer.')
      say(/overrides every member/i.test(s),
        `${tag}: the outward setting says it overrides each member's own choice`,
        'it is a veto, and a moderator turning it on is widening what the community discloses about itself.')
      // Back to People so the assertions below are unaffected.
      await page3.getByRole('tab', { name: /^People$/ }).click()
      await page3.waitForTimeout(200)
    }

    const historyTab = page3.getByRole('tab', { name: /^History$/ })
    say(await historyTab.count() === 1, `${tag}: Manage has a History group`, 'design §8.1: People · Settings · History.')
    if (await historyTab.count()) {
      // 🔴 elementFromPoint, not merely present: a control that renders
      //    perfectly and cannot be clicked passes every screenshot.
      // 🔴 SCROLL IT INTO VIEW FIRST. elementFromPoint takes VIEWPORT
      //    coordinates, and the Manage card sits far down a long page -- an
      //    off-screen element returns null and reads exactly like a control
      //    covered by something.
      await historyTab.scrollIntoViewIfNeeded()
      await page3.waitForTimeout(150)
      const box = await historyTab.boundingBox()
      const hit = await page3.evaluate(([x, y]) => {
        const el = document.elementFromPoint(x, y)
        return el ? el.closest('[role="tab"]')?.textContent ?? el.tagName : null
      }, [box.x + box.width / 2, box.y + box.height / 2])
      say(hit === 'History', `${tag}: the History tab is reachable at its own centre`,
        `elementFromPoint returned ${JSON.stringify(hit)}`)

      await historyTab.click()
      await page3.waitForTimeout(250)
      const manageText = await page3.locator('body').innerText()
      say(/Members see this too/i.test(manageText),
        `${tag}: the moderator's History says members see the same facts`,
        'design §8.1: "the moderator\'s view adds the controls, not the facts."')
      // 51 fixtures, page size 50 -- the 51st is the pagination assertion.
      // Scoped to the Manage card: the governance panel below renders the SAME
      // component, so an unscoped count sees two and this goes red on correct code.
      say(await page3.locator('[data-testid="community-manage"] [data-testid="history-more"]:visible').count() === 1,
        `${tag}: the trail pages past its first 50 entries`,
        'a 50-entry fixture renders identically whether paging works or not.')
    }

    await page3.screenshot({ path: `manage-shots/manage-live-${scheme}-${vp.name}.png`, fullPage: true })
    await page3.close()

    await context.close()
  }
}

await browser.close()
console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAIL`)
process.exit(failed === 0 ? 0 : 1)
