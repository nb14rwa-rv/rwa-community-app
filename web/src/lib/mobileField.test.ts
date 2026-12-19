import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolvePhoneEntry, INVALID_MOBILE_NOTE, type PhoneInfo } from './mobileField.ts'

const none: PhoneInfo = { has_number: false, number: null, last4: null, confirmed_at: null, can_edit: true }
const has: PhoneInfo = { has_number: true, number: '9876543210', last4: '3210', confirmed_at: null, can_edit: true }

test('no info loaded: the field is hidden, nothing is saved', () => {
  assert.deepEqual(resolvePhoneEntry(null, '9876543210'), { kind: 'skip' })
})

test('a person the server will not let you edit is skipped', () => {
  assert.deepEqual(resolvePhoneEntry({ ...none, can_edit: false }, '9876543210'), { kind: 'skip' })
})

test('a blank box saves nothing', () => {
  assert.deepEqual(resolvePhoneEntry(none, ''), { kind: 'skip' })
  assert.deepEqual(resolvePhoneEntry(none, '   '), { kind: 'skip' })
})

test('a new number is saved as ten digits however it is typed', () => {
  assert.deepEqual(resolvePhoneEntry(none, '+91 98765-43210'), { kind: 'save', mobile: '9876543210' })
  assert.deepEqual(resolvePhoneEntry(none, '09876543210'), { kind: 'save', mobile: '9876543210' })
})

test('leaving the prefilled number as it is saves nothing', () => {
  assert.deepEqual(resolvePhoneEntry(has, '9876543210'), { kind: 'skip' })
  assert.deepEqual(resolvePhoneEntry(has, '98765 43210'), { kind: 'skip' })
})

test('typing a different number replaces it', () => {
  assert.deepEqual(resolvePhoneEntry(has, '9123456789'), { kind: 'save', mobile: '9123456789' })
})

test('only the last four digits known, box left empty: the number on file is never erased', () => {
  assert.deepEqual(resolvePhoneEntry({ ...has, number: null }, ''), { kind: 'skip' })
})

test('a number that is not a mobile number is invalid, not saved', () => {
  assert.deepEqual(resolvePhoneEntry(none, '12345'), { kind: 'invalid' })
  assert.deepEqual(resolvePhoneEntry(none, '1234567890'), { kind: 'invalid' })
})

test('the invalid-number note says what to fix', () => {
  assert.match(INVALID_MOBILE_NOTE, /10 digits/)
})

test('an untouched prefilled number that is not a mobile (a landline, a 12-digit import) is skipped, never flagged invalid', () => {
  assert.deepEqual(resolvePhoneEntry({ ...has, number: '2223456789' }, '2223456789'), { kind: 'skip' })
  assert.deepEqual(resolvePhoneEntry({ ...has, number: '98765432101' }, '98765432101'), { kind: 'skip' })
  assert.deepEqual(resolvePhoneEntry({ ...has, number: '2223456789' }, '12345'), { kind: 'invalid' })
})
