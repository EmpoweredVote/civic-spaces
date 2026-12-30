/**
 * Drives the Manage tab inside a community — Phase 20-02 plan 2, task 6.
 *
 * Run:  npm run with-dev -- "npm run shoot:manage -- --port {port}"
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

    const more = page.getByRole('button', { name: /show more/i })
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

    await context.close()
  }
}

await browser.close()
console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAIL`)
process.exit(failed === 0 ? 0 : 1)
