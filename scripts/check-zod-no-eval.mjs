#!/usr/bin/env node
/**
 * check-zod-no-eval.mjs — the app's Zod schemas never try to evaluate a string as code
 * (security audit F6-03).
 *
 * Run: npm run check:zod-no-eval     (no network, no credential, < 1s)
 *
 * Zod 4 probes `Function('')` the first time it parses an object, to decide whether to use
 * its compiled fast path. The site's Content-Security-Policy has no 'unsafe-eval', so that
 * probe is a CSP violation in every visitor's console. src/lib/validators.ts turns the fast
 * path off with z.config({ jitless: true }). This check counts calls to the global Function
 * constructor while the real schemas parse: it found 2 on the old validators.ts and must
 * find 0.
 */
import { createPostSchema, createReplySchema } from '../src/lib/validators.ts'

let calls = 0
const RealFunction = globalThis.Function
globalThis.Function = new Proxy(RealFunction, {
  apply(target, self, args) { calls += 1; return Reflect.apply(target, self, args) },
  construct(target, args) { calls += 1; return Reflect.construct(target, args) },
})

const post = createPostSchema.safeParse({ title: 'A title', body: 'A body' })
const reply = createReplySchema ? createReplySchema.safeParse({ body: 'A reply' }) : { success: true }
globalThis.Function = RealFunction

let failed = 0
const check = (label, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) failed += 1 }
check('the schemas still accept valid input', post.success && reply.success)
check(`no Function() evaluation while parsing (saw ${calls})`, calls === 0)
process.exit(failed ? 1 : 0)
