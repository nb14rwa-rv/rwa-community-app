import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { adminInviteLink, parseAdminInvite, stashAdminTarget, takeAdminTarget } from './adminLink.ts'

const O = 'https://nb14-rwa.pages.dev'

test('adminInviteLink carries door, name and mobile, encoded', () => {
  const u = new URL(adminInviteLink(O, { door: '13-5C', name: 'Asha & Rao', mobile: '98765 43210' }))
  assert.equal(u.origin + u.pathname, `${O}/admin`)
  assert.equal(u.searchParams.get('invite'), '13-5C')
  assert.equal(u.searchParams.get('name'), 'Asha & Rao')
  assert.equal(u.searchParams.get('mobile'), '9876543210')
})

test('adminInviteLink leaves out empty name and mobile', () => {
  assert.equal(adminInviteLink(O, { door: '91A', name: ' ', mobile: '' }), `${O}/admin?invite=91A`)
})

test('parseAdminInvite round-trips and rejects a missing door', () => {
  const link = adminInviteLink(O, { door: '91A', name: 'Asha Rao', mobile: '9876543210' })
  assert.deepEqual(parseAdminInvite(new URL(link).search), { door: '91A', name: 'Asha Rao', mobile: '9876543210' })
  assert.equal(parseAdminInvite(''), null)
  assert.equal(parseAdminInvite('?invite=%20'), null)
})

test('parseAdminInvite trims and caps what a crafted link can show', () => {
  const r = parseAdminInvite('?invite=' + 'x'.repeat(100) + '&name=' + 'n'.repeat(200) + '&mobile=abc')
  assert.ok(r && r.door.length <= 20 && r.name.length <= 80 && r.mobile === '')
})

function stub() {
  const m = new Map<string, string>()
  ;(globalThis as any).sessionStorage = {
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
    removeItem: (k: string) => { m.delete(k) },
  }
  return m
}
let store: Map<string, string>
beforeEach(() => { store = stub() })

test('stash then take returns the target once', () => {
  stashAdminTarget('/admin', '?invite=91A')
  assert.equal(takeAdminTarget(), '/admin?invite=91A')
  assert.equal(takeAdminTarget(), null)
  assert.equal(store.size, 0)
})

test('only /admin paths are stashed or returned', () => {
  stashAdminTarget('/dashboard', '')
  assert.equal(takeAdminTarget(), null)
  store.set('nb14.adminTarget', JSON.stringify({ target: '//evil.example', ts: Date.now() }))
  assert.equal(takeAdminTarget(), null)
})

test('an expired target is dropped', () => {
  stashAdminTarget('/admin', '?invite=91A', 1_000)
  assert.equal(takeAdminTarget(1_000 + 11 * 60_000), null)
})
