import { test } from 'node:test'
import assert from 'node:assert/strict'
import { percent, donutSlices, reminderForGroup, reminderForDoor } from './dashboard.ts'
import { fyLabel } from './fees.ts'

test('percent rounds half up and guards bad input', () => {
  assert.equal(percent(49, 134), 37)
  assert.equal(percent(0, 0), 0)
  assert.equal(percent(5, 0), 0)
  assert.equal(percent(3, 2), 100)
  assert.equal(percent(1, 2), 50)
  assert.equal(percent(1, 8), 13)
  assert.equal(percent(-5, 10), 0)
})

test('donutSlices returns nothing when the total is not positive', () => {
  assert.deepEqual(donutSlices([0, 0]), [])
  assert.deepEqual(donutSlices([]), [])
})

test('donutSlices gives fractions of one turn', () => {
  const s = donutSlices([1, 1, 2])
  assert.deepEqual(
    s.map((x) => x.start),
    [0, 0.25, 0.5],
  )
  assert.deepEqual(
    s.map((x) => x.length),
    [0.25, 0.25, 0.5],
  )
})

test('donutSlices treats negative and non-finite values as 0', () => {
  const s = donutSlices([-1, 2, Number.NaN, Infinity])
  assert.deepEqual(
    s.map((x) => x.length),
    [0, 1, 0, 0],
  )
  const total = donutSlices([1, 2, 3]).reduce((a, x) => a + x.length, 0)
  assert.ok(Math.abs(total - 1) < 1e-9)
})

test('reminderForGroup is generic and names no door', () => {
  const t = reminderForGroup({ fromYear: 2021, toYear: 2024, recordedUntil: '2025-11-30' })
  assert.ok(t.includes(fyLabel(2021)))
  assert.ok(t.includes(fyLabel(2024)))
  assert.ok(t.includes('Payments recorded up to 30 Nov 2025'))
  assert.ok(!/\bdoor\s*\d/i.test(t))
})

test('reminderForGroup omits the recorded-until sentence when null', () => {
  const t = reminderForGroup({ fromYear: 2021, toYear: 2024, recordedUntil: null })
  assert.ok(!t.includes('Payments recorded up to'))
  assert.ok(t.includes(fyLabel(2021)))
})

test('reminderForDoor names the door and each year', () => {
  const t = reminderForDoor('88', [2021, 2023])
  assert.ok(t.includes('88'))
  assert.ok(t.includes('2021-22'))
  assert.ok(t.includes('2023-24'))
  assert.ok(t.includes('one-to-one'))
})
