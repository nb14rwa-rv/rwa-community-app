import { test } from 'node:test'
import assert from 'node:assert/strict'
import { navItems, isActive } from './nav.ts'

const labels = (o: { verified: boolean; isAdmin: boolean }) => navItems(o).map((i) => i.label)

test('verified resident gets Home and Directory', () => {
  assert.deepEqual(labels({ verified: true, isAdmin: false }), ['Home', 'Directory'])
})

test('admin who is not verified gets Directory, Dashboard, Admin', () => {
  assert.deepEqual(labels({ verified: false, isAdmin: true }), ['Directory', 'Dashboard', 'Admin'])
})

test('admin and verified gets Home, Directory, Dashboard, Admin in order', () => {
  assert.deepEqual(labels({ verified: true, isAdmin: true }), ['Home', 'Directory', 'Dashboard', 'Admin'])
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

test('isActive for an admin: Directory at /directory and /door, Home only at /', () => {
  const items = navItems({ verified: true, isAdmin: true })
  const home = items.find((i) => i.label === 'Home')!
  const directory = items.find((i) => i.label === 'Directory')!
  assert.equal(isActive(directory, '/directory'), true)
  assert.equal(isActive(directory, '/door'), true)
  assert.equal(isActive(directory, '/'), false)
  assert.equal(isActive(home, '/'), true)
  assert.equal(isActive(home, '/door'), false)
})
