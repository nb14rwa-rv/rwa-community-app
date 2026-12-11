import { test } from 'node:test'
import assert from 'node:assert/strict'
import { navItems, isActive } from './nav.ts'

const labels = (o: { verified: boolean; isAdmin: boolean }) => navItems(o).map((i) => i.label)

test('verified resident gets Households, My household, Directory', () => {
  assert.deepEqual(labels({ verified: true, isAdmin: false }), ['Households', 'My household', 'Directory'])
})

test('admin who is not verified gets Households, Directory, Dashboard, Admin', () => {
  assert.deepEqual(labels({ verified: false, isAdmin: true }), ['Households', 'Directory', 'Dashboard', 'Admin'])
})

test('admin and verified gets all five in order', () => {
  assert.deepEqual(labels({ verified: true, isAdmin: true }), ['Households', 'My household', 'Directory', 'Dashboard', 'Admin'])
})

test('unverified non-admin gets nothing', () => {
  assert.deepEqual(navItems({ verified: false, isAdmin: false }), [])
})

test('isActive: Households at / and /door, not /directory; Directory at /directory', () => {
  const items = navItems({ verified: true, isAdmin: true })
  const households = items.find((i) => i.label === 'Households')!
  const directory = items.find((i) => i.label === 'Directory')!
  assert.equal(isActive(households, '/'), true)
  assert.equal(isActive(households, '/door'), true)
  assert.equal(isActive(households, '/directory'), false)
  assert.equal(isActive(directory, '/directory'), true)
  assert.equal(isActive(directory, '/'), false)
})
