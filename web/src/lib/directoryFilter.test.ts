import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  EMPTY_FILTERS, activeGroups, ageBand, applyFilters, filterOptions,
  type DirPerson, type DoorInfo, type Filters,
} from './directoryFilter.ts'

const person = (o: Partial<DirPerson> & { house_no: string; full_name: string }): DirPerson => ({
  phone: null, claimed: true, occupation: null, blood_group: null, ...o,
})
const door = (house_no: string, o: Partial<DoorInfo> = {}): DoorInfo => ({
  house_no, main_road: null, cross_road: null, sub_status: 'none', ...o,
})
const doors = new Map<string, DoorInfo>([
  ['1', door('1', { main_road: 'Main A', sub_status: 'paid' })],
  ['2', door('2', { cross_road: '1st Cross', sub_status: 'unpaid' })],
  ['3', door('3', { main_road: 'Main B' })],
])
const people = [
  person({ house_no: '1', full_name: 'Asha', blood_group: 'O+', occupation: 'Doctor', age: 45, gender: 'F' }),
  person({ house_no: '2', full_name: 'Bala', blood_group: 'A+', occupation: 'doctor', age: 17, gender: 'M' }),
  person({ house_no: '3', full_name: 'Chitra', occupation: 'Teacher', age: null, gender: null }),
]
const f = (o: Partial<Filters>): Filters => ({ ...EMPTY_FILTERS, ...o })
const names = (r: DirPerson[]) => r.map((p) => p.full_name)

test('empty filters change nothing', () => {
  assert.deepEqual(names(applyFilters(people, doors, EMPTY_FILTERS, '')), ['Asha', 'Bala', 'Chitra'])
})
test('or within a group', () => {
  assert.deepEqual(names(applyFilters(people, doors, f({ blood: ['O+', 'A+'] }), '')), ['Asha', 'Bala'])
})
test('and across groups', () => {
  assert.deepEqual(names(applyFilters(people, doors, f({ blood: ['O+', 'A+'], professions: ['Doctor'], roads: ['1st Cross'] }), '')), ['Bala'])
})
test('roads match main or cross', () => {
  assert.deepEqual(names(applyFilters(people, doors, f({ roads: ['Main A', '1st Cross'] }), '')), ['Asha', 'Bala'])
})
test('a main road selection does not match a cross road of another name', () => {
  assert.deepEqual(names(applyFilters(people, doors, f({ roads: ['Main B'] }), '')), ['Chitra'])
})
test('status filter uses the door colour', () => {
  assert.deepEqual(names(applyFilters(people, doors, f({ status: ['unpaid'] }), '')), ['Bala'])
  assert.deepEqual(names(applyFilters(people, doors, f({ status: ['none'] }), '')), ['Chitra'])
})
test('unknown age or gender never matches an active age or gender group', () => {
  assert.deepEqual(names(applyFilters(people, doors, f({ ageBands: ['18-39', '40-59', '60+', 'u18'] }), '')), ['Asha', 'Bala'])
  assert.deepEqual(names(applyFilters(people, doors, f({ gender: ['F', 'M'] }), '')), ['Asha', 'Bala'])
})
test('age band edges 17 18 39 40 59 60', () => {
  assert.deepEqual([17, 18, 39, 40, 59, 60].map(ageBand), ['u18', '18-39', '18-39', '40-59', '40-59', '60+'])
  assert.equal(ageBand(null), null)
  assert.equal(ageBand(undefined), null)
})
test('profession matching ignores case', () => {
  assert.deepEqual(names(applyFilters(people, doors, f({ professions: ['Doctor'] }), '')), ['Asha', 'Bala'])
})
test('search by door, name or occupation still works with filters', () => {
  assert.deepEqual(names(applyFilters(people, doors, f({ roads: ['Main A', 'Main B'] }), 'teach')), ['Chitra'])
  assert.deepEqual(names(applyFilters(people, doors, EMPTY_FILTERS, ' 2 ')), ['Bala'])
})
test('a person whose door is unknown matches no road or status group but is kept by empty groups', () => {
  const stray = person({ house_no: '9', full_name: 'Zed' })
  assert.deepEqual(names(applyFilters([stray], doors, EMPTY_FILTERS, '')), ['Zed'])
  assert.deepEqual(names(applyFilters([stray], doors, f({ roads: ['Main A'] }), '')), [])
})
test('activeGroups counts non-empty groups', () => {
  assert.equal(activeGroups(EMPTY_FILTERS), 0)
  assert.equal(activeGroups(f({ blood: ['O+', 'A+'], roads: ['Main A'] })), 2)
})
test('filterOptions: distinct sorted roads, blood in standard order, professions de-duplicated by case', () => {
  const o = filterOptions(people, [...doors.values()])
  assert.deepEqual(o.roads, ['1st Cross', 'Main A', 'Main B'])
  assert.deepEqual(o.blood, ['A+', 'O+'])
  assert.deepEqual(o.professions, ['Doctor', 'Teacher'])
})
