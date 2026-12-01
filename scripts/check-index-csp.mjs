#!/usr/bin/env node
/**
 * check-index-csp.mjs — index.html must carry no inline script (security audit F6-03).
 *
 * Run: npm run check:index-csp            (no network, no credential, < 1s)
 *      node scripts/check-index-csp.mjs dist/index.html   (the BUILT page, after npm run build)
 *
 * The site's Content-Security-Policy will allow script FILES from this site and named hosts
 * only. An inline <script> body, an on*= handler attribute or a javascript: URL is blocked
 * under it, so the theme resolver lives in public/theme-init.js and index.html loads it with
 * a plain <script src>. This check failed on the old index.html (2 of 10) and passes now.
 *
 * 🔴 Checks 5–10 run the SHIPPED public/theme-init.js, not a copy of it, against a stand-in
 * document and localStorage. A check that re-implemented the resolver would pass while the
 * shipped file was wrong.
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'
import vm from 'node:vm'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const htmlPath = process.argv[2] ? resolve(process.argv[2]) : join(root, 'index.html')
const html = readFileSync(htmlPath, 'utf8')
const themeInit = readFileSync(join(root, 'public/theme-init.js'), 'utf8')

let n = 0
let passed = 0
let failed = 0
function check(label, ok, detail) {
  n += 1
  if (ok) {
    passed += 1
    console.log(`PASS ${String(n).padStart(2)}  ${label}`)
  } else {
    failed += 1
    console.log(`FAIL ${String(n).padStart(2)}  ${label}${detail === undefined ? '' : `\n          ${detail}`}`)
  }
}

console.log(`Checking ${htmlPath}\n`)

const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].map((m) => ({
  attrs: m[1],
  body: m[2],
  tag: m[0].slice(0, 80),
}))
const head = html.slice(0, html.search(/<\/head>/i))
const headScripts = [...head.matchAll(/<script\b([^>]*)>/gi)].map((m) => m[1])

const bad = scripts.filter((s) => !/\bsrc\s*=/.test(s.attrs) || s.body.trim() !== '')
check('every <script> has a src and no body', scripts.length > 0 && bad.length === 0,
  bad.map((s) => s.tag.replace(/\s+/g, ' ')).join('\n          '))

const handlers = [...html.matchAll(/<[a-z][^>]*?\s(on[a-z]+)\s*=/gi)].map((m) => m[1])
check('no inline event handler attributes (onload=, onclick=, ...)', handlers.length === 0, handlers.join(', '))

check('no javascript: URLs', !/javascript:/i.test(html))

const theme = headScripts.find((a) => /src="\/theme-init\.js"/.test(a))
// No async/defer/module: it must run before first paint, or a light-mode visitor sees a dark flash.
check('the theme resolver is a plain blocking script in <head>',
  theme !== undefined && !/async|defer|type="module"/.test(theme), theme)

// --- the shipped theme-init.js still resolves the theme ---------------------------------

function run({ cookie = '', stored = null, storageThrows = false } = {}) {
  const classes = new Set()
  const sandbox = {
    document: { cookie, documentElement: { classList: { add: (c) => classes.add(c) } } },
    localStorage: {
      getItem: (k) => {
        if (storageThrows) throw new Error('storage blocked')
        return k === 'ev:color-scheme' ? stored : null
      },
    },
  }
  vm.runInNewContext(themeInit, sandbox)
  return classes.has('dark') ? 'dark' : 'light'
}

check('no choice anywhere: dark', run() === 'dark')
check('ev_theme=light cookie: light', run({ cookie: 'a=1; ev_theme=light' }) === 'light')
check('legacy ev_color_scheme=light cookie: light', run({ cookie: 'ev_color_scheme=light' }) === 'light')
check('localStorage light, no cookie: light', run({ stored: 'light' }) === 'light')
check('cookie read first: ev_theme=dark beats localStorage light', run({ cookie: 'ev_theme=dark', stored: 'light' }) === 'dark')
check('storage that throws falls to dark', run({ storageThrows: true }) === 'dark')

console.log(`\n${passed} PASS, ${failed} FAIL`)
process.exit(failed === 0 ? 0 : 1)
