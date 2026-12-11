import { test } from 'node:test'
import assert from 'node:assert/strict'
import { percent, donutSlices, reminderForGroup, reminderForDoor, yearsAfter, OVERDUE_FROM, OVERDUE_TO } from './dashboard.ts'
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

test('percent rounds exact halves up despite float error and never returns NaN', () => {
  assert.equal(percent(29, 200), 15)
  assert.equal(percent(1, 200), 1)
  assert.equal(percent(Number.NaN, 10), 0)
  assert.equal(percent(Infinity, 10), 0)
  assert.equal(percent(5, Number.NaN), 0)
  assert.equal(percent(5, Infinity), 0)
})

test('reminderForGroup prints one year when from equals to, and swaps reversed years', () => {
  const one = reminderForGroup({ fromYear: 2023, toYear: 2023, recordedUntil: null })
  assert.ok(one.includes('for 2023-24 is pending'))
  assert.ok(!one.includes('2023-24 to 2023-24'))
  const swapped = reminderForGroup({ fromYear: 2024, toYear: 2021, recordedUntil: null })
  assert.ok(swapped.includes('2021-22 to 2024-25'))
})

test('reminderForDoor falls back when years is empty and sorts and de-duplicates years', () => {
  const empty = reminderForDoor('88', [])
  assert.ok(empty.includes('pending subscription'))
  assert.ok(!empty.includes('pending for .'))
  const t = reminderForDoor('88', [2023, 2021, 2023])
  assert.ok(t.includes('pending for 2021-22, 2023-24.'))
})

test('overdue range constants are ordered', () => {
  assert.ok(OVERDUE_FROM <= OVERDUE_TO)
})

test('yearsAfter returns years later than the cutoff, ascending', () => {
  assert.deepEqual(yearsAfter([], 2024), [])
  assert.deepEqual(yearsAfter([{ year: 2023 }, { year: 2024 }], 2024), [])
  assert.deepEqual(yearsAfter([{ year: 2024 }, { year: 2025 }, { year: 2026 }], 2024), [2025, 2026])
  assert.deepEqual(yearsAfter([{ year: 2026 }, { year: 2022 }, { year: 2025 }], 2024), [2025, 2026])
})
