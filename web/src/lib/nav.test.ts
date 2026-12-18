import { test } from 'node:test'
import assert from 'node:assert/strict'
import { navItems, isActive, withBadge, badgeText } from './nav.ts'

const labels = (o: { verified: boolean; isAdmin: boolean }) => navItems(o).map((i) => i.label)

test('verified resident gets Home and Directory', () => {
  assert.deepEqual(labels({ verified: true, isAdmin: false }), ['Home', 'Directory', 'RWA'])
})

test('admin who is not verified gets Households, Directory, RWA, Dashboard, Admin', () => {
  assert.deepEqual(labels({ verified: false, isAdmin: true }), ['Households', 'Directory', 'RWA', 'Dashboard', 'Admin'])
})

test('admin and verified gets Home, Households, Directory, RWA, Dashboard, Admin in order', () => {
  assert.deepEqual(labels({ verified: true, isAdmin: true }), ['Home', 'Households', 'Directory', 'RWA', 'Dashboard', 'Admin'])
})

test('unverified non-admin gets nothing', () => {
  assert.deepEqual(navItems({ verified: false, isAdmin: false }), [])
})

test('isActive for a resident: Home at / and /door, not /directory; Directory only at /directory', () => {
  const items = navItems({ verified: true, isAdmin: false })
  const home = items.find((i) => i.label === 'Home')!
  const directory = items.find((i) => i.label === 'Directory')!
  assert.equal(isActive(home, '/'), true)
  assert.equal(isActive(home, '/door'), true)
  assert.equal(isActive(home, '/directory'), false)
  assert.equal(isActive(directory, '/directory'), true)
  assert.equal(isActive(directory, '/'), false)
})

test('isActive for an admin: Households at /households and /door, Home only at /', () => {
  const items = navItems({ verified: true, isAdmin: true })
  const home = items.find((i) => i.label === 'Home')!
  const households = items.find((i) => i.label === 'Households')!
  assert.equal(isActive(households, '/households'), true)
  assert.equal(isActive(households, '/door'), true)
  assert.equal(isActive(households, '/'), false)
  assert.equal(isActive(home, '/'), true)
  assert.equal(isActive(home, '/door'), false)
})

test('badgeText hides zero, shows the number, and caps at 9+', () => {
  assert.equal(badgeText(0), null)
  assert.equal(badgeText(-1), null)
  assert.equal(badgeText(1), '1')
  assert.equal(badgeText(9), '9')
  assert.equal(badgeText(10), '9+')
})

test('withBadge puts the count on one item only, and not when it is zero', () => {
  const items = navItems({ verified: true, isAdmin: true })
  const withN = withBadge(items, '/admin', 3)
  assert.equal(withN.find((i) => i.to === '/admin')?.badge, 3)
  assert.equal(withN.filter((i) => i.badge !== undefined).length, 1)
  assert.equal(withBadge(items, '/admin', 0).some((i) => i.badge !== undefined), false)
  assert.equal(items.some((i) => i.badge !== undefined), false)
})
