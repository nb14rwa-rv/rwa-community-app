import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const headers = readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8')
const csp = headers.match(/Content-Security-Policy: (.+)/)?.[1] ?? ''
const sources = (d: string) => csp.split(';').map((s) => s.trim().split(/\s+/)).find((p) => p[0] === d)?.slice(1) ?? []

test('the site sends security headers', () => {
  for (const h of ['X-Content-Type-Options: nosniff', 'Referrer-Policy:', 'Strict-Transport-Security:', 'Permissions-Policy:']) assert.ok(headers.includes(h), h)
  assert.deepEqual(sources('default-src'), ["'self'"])
  assert.deepEqual(sources('frame-ancestors'), ["'none'"])
  assert.ok(!sources('script-src').includes("'unsafe-inline'"))
})

test('the policy allows what the app loads from elsewhere', () => {
  assert.ok(sources('script-src').includes('https://challenges.cloudflare.com'), 'captcha script')
  assert.ok(sources('frame-src').includes('https://challenges.cloudflare.com'), 'captcha frame')
  assert.ok(sources('connect-src').includes('https://*.supabase.co'), 'database')
  for (const d of ['img-src', 'media-src']) assert.ok(sources(d).includes('https://*.cdninstagram.com'), `${d} instagram`)
  assert.ok(sources('img-src').includes('https://*.supabase.co'), 'stored pictures')
})
