import test from 'node:test'
import assert from 'node:assert/strict'
import { profileGaps, filterDirectory, groupByHouse, type Profile } from './profileUtils.ts'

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

import { resolveShares, donorBlocker, toForm, EMPTY_PROFILE } from './profileUtils.ts'

test('sharing follows the values until the person touches a box', () => {
  const f = { ...EMPTY_PROFILE, occupation: 'Doctor', blood: 'O+' }
  assert.deepEqual(resolveShares(f, 40), { shareOcc: true, shareDonor: true })
  assert.deepEqual(resolveShares({ ...EMPTY_PROFILE }, 40), { shareOcc: false, shareDonor: false })
})

test('a touched box keeps the person\'s choice, ticked or not', () => {
  const f = { ...EMPTY_PROFILE, occupation: 'Doctor', blood: 'O+', occTouched: true, shareOcc: false, donorTouched: true, shareDonor: false }
  assert.deepEqual(resolveShares(f, 40), { shareOcc: false, shareDonor: false })
})

test('the donor box ticks itself for an unknown age, and never for a known minor', () => {
  const f = { ...EMPTY_PROFILE, blood: 'A+' }
  assert.equal(resolveShares(f, null).shareDonor, true)
  assert.equal(resolveShares(f, 18).shareDonor, true)
  assert.equal(resolveShares(f, 17).shareDonor, false)
  assert.equal(resolveShares(f, 12).shareDonor, false)
})

test('donorBlocker needs a blood group and stops only a known minor', () => {
  assert.match(donorBlocker(EMPTY_PROFILE, 30) ?? '', /blood group/)
  assert.match(donorBlocker({ ...EMPTY_PROFILE, blood: 'A+' }, 17) ?? '', /under 18/)
  assert.equal(donorBlocker({ ...EMPTY_PROFILE, blood: 'A+' }, null), null)
  assert.equal(donorBlocker({ ...EMPTY_PROFILE, blood: 'A+' }, 30), null)
})

test('a saved profile keeps its saved sharing, a blank one starts untouched', () => {
  const saved = toForm({ person_id: 'a', occupation: 'Doctor', blood_group: 'O+', share_occupation: false, share_blood_donor: false })
  assert.deepEqual(resolveShares(saved, 40), { shareOcc: false, shareDonor: false })
  assert.equal(toForm({ person_id: 'a', occupation: null, blood_group: null, share_occupation: false, share_blood_donor: false }).occTouched, false)
})

test('groupByHouse merges rows of one door, doors in numeric order, members by name', () => {
  const g = groupByHouse([
    { house_no: '10', full_name: 'Zed' }, { house_no: '9', full_name: 'Amy' }, { house_no: '10', full_name: 'Bob' },
  ])
  assert.deepEqual(g.map((x) => x.house_no), ['9', '10'])
  assert.deepEqual(g[1].members.map((m) => m.full_name), ['Bob', 'Zed'])
})

test('groupByHouse treats case and spacing in a door as one door', () => {
  const g = groupByHouse([{ house_no: '12a', full_name: 'A' }, { house_no: ' 12A ', full_name: 'B' }])
  assert.equal(g.length, 1)
  assert.equal(g[0].house_no, '12a')
  assert.equal(g[0].members.length, 2)
})

test('groupByHouse of nothing is nothing', () => {
  assert.deepEqual(groupByHouse([]), [])
})

test('search keeps only the matching member of a household, a door search keeps all', () => {
  const hh = [
    { house_no: '5', full_name: 'Bob K', occupation: null, blood_group: null },
    { house_no: '5', full_name: 'Asha K', occupation: null, blood_group: null },
  ]
  const byName = groupByHouse(filterDirectory(hh, 'bob', ''))
  assert.equal(byName.length, 1)
  assert.deepEqual(byName[0].members.map((m) => m.full_name), ['Bob K'])
  assert.equal(groupByHouse(filterDirectory(hh, '5', ''))[0].members.length, 2)
})
