import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanAge, normalizeMobile } from './phone.ts'

test('cleanAge drops everything that is not a digit and stops at three', () => {
  assert.equal(cleanAge('4a2'), '42')
  assert.equal(cleanAge('abc'), '')
  assert.equal(cleanAge('1234'), '123')
  assert.equal(cleanAge('-5'), '5')
})

test('normalizeMobile accepts ten digits in the usual spellings', () => {
  assert.equal(normalizeMobile('98765 43210'), '9876543210')
  assert.equal(normalizeMobile('+91 98765-43210'), '9876543210')
  assert.equal(normalizeMobile('919876543210'), '9876543210')
  assert.equal(normalizeMobile('09876543210'), '9876543210')
})

test('normalizeMobile refuses short, long, lettered and non-mobile numbers', () => {
  assert.equal(normalizeMobile('98765'), null)
  assert.equal(normalizeMobile('98765432101'), null)
  assert.equal(normalizeMobile('abcdefghij'), null)
  assert.equal(normalizeMobile('1234567890'), null)
  assert.equal(normalizeMobile(''), null)
})
