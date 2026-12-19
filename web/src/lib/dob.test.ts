import test from 'node:test'
import assert from 'node:assert/strict'
import { EMPTY_DOB, ageFromDob, dobError, dobFromInput, dobFromYear, dobLabel, initialDobInput } from './dob.ts'

const today = new Date(2026, 11, 19)

test('age counts completed years on the birthday', () => {
  assert.equal(ageFromDob('1986-12-19', today), 40)
  assert.equal(ageFromDob('1986-12-20', today), 39)
  assert.equal(ageFromDob(null, today), null)
})

test('a 29 Feb birthday passes on 1 Mar in a non-leap year, on 29 Feb in a leap year', () => {
  assert.equal(ageFromDob('2000-02-29', new Date(2027, 1, 28)), 26)
  assert.equal(ageFromDob('2000-02-29', new Date(2027, 2, 1)), 27)
  assert.equal(ageFromDob('2000-02-29', new Date(2028, 1, 29)), 28)
})

test('estimated dates read as "about <year>", exact ones as a full date', () => {
  assert.equal(dobLabel('1984-01-01', true), 'about 1984')
  assert.equal(dobLabel('1984-03-12', false), '12 Mar 1984')
  assert.equal(dobLabel(null, false), null)
})

test('year-only input becomes 1 Jan and must be a 4-digit year within 130 years', () => {
  assert.equal(dobFromYear('1984', today), '1984-01-01')
  assert.equal(dobFromYear('1896', today), '1896-01-01')
  for (const bad of ['84', '2027', '1895', 'abcd', '']) assert.equal(dobFromYear(bad, today), null)
})

test('dobError rejects the future, over 130 years back and impossible dates', () => {
  assert.equal(dobError('2027-01-01', today), 'Date of birth cannot be in the future.')
  assert.equal(dobError('1895-12-18', today), 'Date of birth is too far back.')
  assert.equal(dobError('1896-12-19', today), null)
  assert.equal(dobError('2026-02-30', today), 'Enter a valid date.')
})

test('an untouched estimated or exact date of birth round-trips through the form', () => {
  assert.deepEqual(dobFromInput(initialDobInput('1984-01-01', true), today), { dob: '1984-01-01', estimated: true, error: null })
  assert.deepEqual(dobFromInput(initialDobInput('1984-03-12', false), today), { dob: '1984-03-12', estimated: false, error: null })
})

test('a blank form means no date of birth and no error', () => {
  assert.deepEqual(dobFromInput(EMPTY_DOB, today), { dob: null, estimated: false, error: null })
  assert.deepEqual(initialDobInput(null, false), EMPTY_DOB)
})

test('a bad year in year mode is an error', () => {
  const r = dobFromInput({ mode: 'year', date: '', year: '2099' }, today)
  assert.equal(r.dob, null)
  assert.equal(r.error, 'Enter a 4-digit year, not in the future.')
})
