import test from 'node:test'
import assert from 'node:assert/strict'
import { profileGaps, filterDirectory, type Profile } from './profileUtils.ts'

const prof = (id: string, o: Partial<Profile> = {}): Profile =>
  ({ person_id: id, occupation: null, blood_group: null, share_occupation: false, share_blood_donor: false, ...o })

test('profileGaps lists only adults with neither occupation nor blood group', () => {
  const people = [{ person_id: 'a', age: 40 }, { person_id: 'b', age: 12 }, { person_id: 'c', age: null }, { person_id: 'd', age: 30 }, { person_id: 'e', age: 18 }]
  const profiles = { d: prof('d', { blood_group: 'O+' }), e: prof('e', { occupation: 'Teacher' }) }
  assert.deepEqual(profileGaps(people, profiles), ['a'])
})

test('profileGaps counts a person with a profile row but nothing filled as a gap', () => {
  assert.deepEqual(profileGaps([{ person_id: 'a', age: 50 }], { a: prof('a') }), ['a'])
})

const rows = [
  { house_no: '12', full_name: 'Asha Rao', occupation: 'Doctor', blood_group: 'O+' },
  { house_no: '14', full_name: 'Bala K', occupation: null, blood_group: 'A-' },
  { house_no: '21', full_name: 'Chitra S', occupation: 'Lawyer', blood_group: null },
]

test('filterDirectory by blood group keeps only that group', () => {
  assert.deepEqual(filterDirectory(rows, '', 'O+').map((r) => r.house_no), ['12'])
})

test('filterDirectory searches name, door and occupation, and combines with a group', () => {
  assert.deepEqual(filterDirectory(rows, 'lawyer', '').map((r) => r.house_no), ['21'])
  assert.deepEqual(filterDirectory(rows, '14', '').map((r) => r.house_no), ['14'])
  assert.deepEqual(filterDirectory(rows, 'doc', 'A-').map((r) => r.house_no), [])
  assert.equal(filterDirectory(rows, '', '').length, 3)
})
