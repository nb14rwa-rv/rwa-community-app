import { test } from 'node:test'
import assert from 'node:assert/strict'
import { percent, donutSlices, reminderForGroup, reminderForDoor, yearsAfter, OVERDUE_FROM, OVERDUE_TO, formatRupees, isStale, headlineTiles, yearsSummary } from './dashboard.ts'
import type { Headline } from './dashboard.ts'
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

const HEAD: Headline = {
  fy_year: 2026, fy_billed: 199000, fy_collected: 99500, outstanding_rupees: 272500, outstanding_doors: 120,
  last_payment_on: '2026-12-12', days_stale: 3, doors_nonvacant: 481, doors_with_member: 222,
  people_total: 693, people_signed_in: 1, signups_7d: 2, doors_with_head: 286,
  pending_listings: 1, pending_claims: 0, stale_invites: 2, needs_you: 3,
}
const tile = (h: Headline, key: string) => headlineTiles(h).find((t) => t.key === key)!

test('formatRupees uses Indian grouping and guards bad input', () => {
  assert.equal(formatRupees(468000), 'Rs 4,68,000')
  assert.equal(formatRupees(0), 'Rs 0')
  assert.equal(formatRupees(999), 'Rs 999')
  assert.equal(formatRupees(-1500), 'Rs -1,500')
  assert.equal(formatRupees(Number.NaN), 'Rs 0')
})

test('isStale: null is stale, 30 days is not, 31 is', () => {
  assert.equal(isStale(null), true)
  assert.equal(isStale(30), false)
  assert.equal(isStale(31), true)
})

test('headlineTiles gives six tiles in the spec order', () => {
  assert.deepEqual(headlineTiles(HEAD).map((t) => t.key), ['collected', 'outstanding', 'members', 'signedin', 'heads', 'needs'])
})

test('collected tile warns instead of showing a percentage when payments are stale', () => {
  const t = tile({ ...HEAD, days_stale: 380, last_payment_on: '2025-11-30' }, 'collected')
  assert.equal(t.tone, 'warn')
  assert.ok(t.value.includes('30 Nov 2025'))
  assert.ok(!t.value.includes('%'))
})

test('collected tile shows percent of billed when fresh', () => {
  const t = tile(HEAD, 'collected')
  assert.equal(t.value, '50%')
  assert.equal(t.tone, 'neutral')
  assert.ok(t.caption.includes('Rs 99,500') && t.caption.includes('Rs 1,99,000') && t.caption.includes('2026-27'))
})

test('collected tile handles no payments and no charges without NaN', () => {
  assert.equal(tile({ ...HEAD, last_payment_on: null, days_stale: null }, 'collected').value, 'No payments entered')
  const none = headlineTiles({ ...HEAD, fy_billed: 0, fy_collected: 0 })
  assert.equal(none.find((t) => t.key === 'collected')!.value, 'No charges yet')
  for (const t of none) assert.ok(!/NaN|undefined|Infinity/.test(t.value + t.caption))
})

test('outstanding tile names its year range and tone', () => {
  const t = tile(HEAD, 'outstanding')
  assert.equal(t.value, 'Rs 2,72,500')
  assert.equal(t.tone, 'bad')
  assert.ok(t.caption.includes('120 doors') && t.caption.includes('2021-22 to 2025-26'))
  assert.equal(tile({ ...HEAD, outstanding_rupees: 0, outstanding_doors: 0 }, 'outstanding').tone, 'good')
})

test('coverage, sign-in and needs-you tiles', () => {
  assert.equal(tile(HEAD, 'members').value, '222 / 481')
  assert.ok(tile(HEAD, 'members').caption.startsWith('46%'))
  assert.equal(tile(HEAD, 'signedin').value, '1 / 693')
  assert.ok(tile(HEAD, 'signedin').caption.includes('2 new sign-ups'))
  assert.equal(tile(HEAD, 'heads').value, '286 / 481')
  assert.equal(tile(HEAD, 'needs').value, '3')
  assert.equal(tile(HEAD, 'needs').tone, 'warn')
  assert.equal(tile({ ...HEAD, needs_you: 0, pending_listings: 0, stale_invites: 0 }, 'needs').tone, 'good')
})

test('outstanding is amber and says "as entered up to" when payments are stale, never red', () => {
  const t = tile({ ...HEAD, days_stale: 380, last_payment_on: '2025-11-30' }, 'outstanding')
  assert.equal(t.tone, 'warn')
  assert.ok(t.caption.includes('as entered up to 30 Nov 2025'))
  const nothing = tile({ ...HEAD, days_stale: null, last_payment_on: null }, 'outstanding')
  assert.equal(nothing.tone, 'warn')
  assert.ok(!/NaN|undefined|null/.test(nothing.caption))
})

test('yearsSummary compresses runs and lists gaps', () => {
  assert.equal(yearsSummary([]), '')
  assert.equal(yearsSummary([2022]), '2022-23')
  assert.equal(yearsSummary([2024, 2022]), '2022-23 and 2024-25')
  assert.equal(yearsSummary([2021, 2022, 2023, 2024]), '2021-22 to 2024-25')
  assert.equal(yearsSummary([2021, 2022, 2024]), '2021-22, 2022-23, 2024-25')
})
