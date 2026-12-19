import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  EMPTY_FILTERS, activeGroups, ageBand, ageRangeError, applyFilters, filterOptions,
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

const range = (min: number | null, max: number | null) => f({ ageRange: { min, max } })
test('age range: inclusive edges, either bound may be blank', () => {
  assert.deepEqual(names(applyFilters(people, doors, range(45, 60), '')), ['Asha'])
  assert.deepEqual(names(applyFilters(people, doors, range(20, 45), '')), ['Asha'])
  assert.deepEqual(names(applyFilters(people, doors, range(18, null), '')), ['Asha'])
  assert.deepEqual(names(applyFilters(people, doors, range(null, 17), '')), ['Bala'])
})
test('age range: people with an unknown age never match an active range, and a blank range keeps them', () => {
  assert.deepEqual(names(applyFilters(people, doors, range(0, 130), '')), ['Asha', 'Bala'])
  assert.deepEqual(names(applyFilters(people, doors, range(null, null), '')), ['Asha', 'Bala', 'Chitra'])
})
test('age range: a reversed range matches nobody', () => {
  assert.deepEqual(names(applyFilters(people, doors, range(60, 20), '')), [])
})
test('age range combines with bands and gender (and)', () => {
  assert.deepEqual(names(applyFilters(people, doors, f({ ageRange: { min: 10, max: 50 }, gender: ['M'] }), '')), ['Bala'])
  assert.deepEqual(names(applyFilters(people, doors, f({ ageRange: { min: 10, max: 50 }, ageBands: ['40-59'] }), '')), ['Asha'])
})
test('activeGroups counts the age range once, and only when a bound is set', () => {
  assert.equal(activeGroups(EMPTY_FILTERS), 0)
  assert.equal(activeGroups(range(30, null)), 1)
  assert.equal(activeGroups(f({ ageRange: { min: 10, max: 50 }, gender: ['M'] })), 2)
})
test('ageRangeError only fires when both bounds are set and reversed', () => {
  assert.equal(ageRangeError({ min: 60, max: 20 }), 'The first age must not be above the second.')
  assert.equal(ageRangeError({ min: 20, max: 60 }), null)
  assert.equal(ageRangeError({ min: 20, max: 20 }), null)
  assert.equal(ageRangeError({ min: null, max: 20 }), null)
  assert.equal(ageRangeError({ min: null, max: null }), null)
})

// ---- no mobile on file (admin only: the list only carries hasMobile for admins)
const withMobile = [
  person({ house_no: '1', full_name: 'Asha', hasMobile: true, age: 45 }),
  person({ house_no: '2', full_name: 'Bala', hasMobile: false, age: 17 }),
  person({ house_no: '3', full_name: 'Chitra' }),
]
test('noMobile keeps only people known to have no number', () => {
  assert.deepEqual(names(applyFilters(withMobile, doors, f({ noMobile: true }), '')), ['Bala'])
})
test('noMobile off imposes nothing', () => {
  assert.deepEqual(names(applyFilters(withMobile, doors, EMPTY_FILTERS, '')), ['Asha', 'Bala', 'Chitra'])
})
test('noMobile combines with another filter (and)', () => {
  assert.deepEqual(names(applyFilters(withMobile, doors, f({ noMobile: true, roads: ['Main A'] }), '')), [])
  assert.deepEqual(names(applyFilters(withMobile, doors, f({ noMobile: true, roads: ['1st Cross'] }), '')), ['Bala'])
})
test('activeGroups counts noMobile once', () => {
  assert.equal(activeGroups(f({ noMobile: true })), 1)
  assert.equal(activeGroups(f({ noMobile: true, gender: ['F'] })), 2)
})
