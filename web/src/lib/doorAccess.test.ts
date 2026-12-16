import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canOpenDoor } from './doorAccess.ts'

test('an admin may open any door', () => {
  assert.equal(canOpenDoor({ isAdmin: true, houses: [] }, '91A'), true)
})

test('a resident may open a door in their houses', () => {
  assert.equal(canOpenDoor({ isAdmin: false, houses: ['91A', '91B'] }, '91B'), true)
})

test('a resident may not open another door or an empty one', () => {
  assert.equal(canOpenDoor({ isAdmin: false, houses: ['91A'] }, '92'), false)
  assert.equal(canOpenDoor({ isAdmin: false, houses: ['91A'] }, ''), false)
})

test('the door number is compared exactly', () => {
  assert.equal(canOpenDoor({ isAdmin: false, houses: ['91A'] }, '91'), false)
  assert.equal(canOpenDoor({ isAdmin: false, houses: ['91'] }, '91A'), false)
})
