import { test } from 'node:test'
import assert from 'node:assert/strict'
import { daysSince, reminderStatus, indexReminders, reminderPhone, REMIND_GAP_DAYS, applyReminderFilters, activeReminderGroups, EMPTY_REMINDER_FILTERS } from './reminders.ts'
import type { WorkRow } from './reminders.ts'

const NOW = new Date(2026, 11, 15, 10, 0)

test('daysSince counts calendar days and never goes negative', () => {
  assert.equal(daysSince(new Date(2026, 11, 15, 1).toISOString(), NOW), 0)
  assert.equal(daysSince(new Date(2026, 11, 12, 23).toISOString(), NOW), 3)
  assert.equal(daysSince(new Date(2027, 0, 1).toISOString(), NOW), 0)
  assert.equal(daysSince('garbage', NOW), 0)
})

test('reminderStatus: never, recent (under 7 days) and old', () => {
  assert.deepEqual(reminderStatus(null, NOW), { text: 'Not reminded yet', recent: false, days: null })
  const r = reminderStatus(new Date(2026, 11, 12, 9).toISOString(), NOW)
  assert.equal(r.text, 'Last reminded 12 Dec (3 days ago)')
  assert.equal(r.recent, true)
  assert.equal(reminderStatus(new Date(2026, 11, 15, 9).toISOString(), NOW).text, 'Last reminded 15 Dec (today)')
  assert.ok(reminderStatus(new Date(2026, 11, 14, 9).toISOString(), NOW).text.endsWith('(yesterday)'))
  assert.equal(reminderStatus(new Date(2026, 11, 15 - REMIND_GAP_DAYS, 9).toISOString(), NOW).recent, false)
  assert.equal(reminderStatus(new Date(2026, 11, 15 - REMIND_GAP_DAYS + 1, 9).toISOString(), NOW).recent, true)
})

test('indexReminders separates the group from doors', () => {
  const g = { kind: 'group' as const, house_no: null, last_sent_at: 'a', times: 1 }
  const d = { kind: 'door' as const, house_no: '91A', last_sent_at: 'b', times: 2 }
  assert.deepEqual(indexReminders([g, d]), { byDoor: { '91A': d }, group: g })
  assert.deepEqual(indexReminders([]), { byDoor: {}, group: null })
})

test('reminderPhone prefers the head, skips blanks, else null', () => {
  assert.equal(reminderPhone([{ phones: ['111'] }, { is_head: true, phones: [' ', '222'] }]), '222')
  assert.equal(reminderPhone([{ is_head: true, phones: [] }, { phones: ['333'] }]), '333')
  assert.equal(reminderPhone([{ phones: null }]), null)
  assert.equal(reminderPhone([]), null)
})

const row = (o: Partial<WorkRow>): WorkRow => ({
  house_no: '1', main_road: 'A Main', cross_road: '1st Cross', head_name: null, owed_years: [2023], owed_rupees: 500,
  times: 0, last_sent_at: null, paid_since_rupees: 0, ...o,
})
const ago = (days: number) => new Date(2026, 11, 15 - days, 9, 0).toISOString()
const run = (rows: WorkRow[], f: Partial<typeof EMPTY_REMINDER_FILTERS>) => applyReminderFilters(rows, { ...EMPTY_REMINDER_FILTERS, ...f }, NOW).map((r) => r.house_no)

test('no filters returns everything in the given order', () => {
  assert.deepEqual(run([row({ house_no: 'b' }), row({ house_no: 'a' })], {}), ['b', 'a'])
})

test('road filter matches the main or the cross road', () => {
  const rows = [row({ house_no: '1' }), row({ house_no: '2', main_road: 'B Main', cross_road: '2nd Cross' })]
  assert.deepEqual(run(rows, { roads: ['2nd Cross'] }), ['2'])
  assert.deepEqual(run(rows, { roads: ['A Main', 'B Main'] }), ['1', '2'])
})

test('years and amount filters are minimums', () => {
  const rows = [row({ house_no: '1', owed_years: [2023], owed_rupees: 900 }), row({ house_no: '2', owed_years: [2022, 2023, 2024], owed_rupees: 3000 })]
  assert.deepEqual(run(rows, { minYears: 3 }), ['2'])
  assert.deepEqual(run(rows, { minAmount: 1000 }), ['2'])
  assert.deepEqual(run(rows, { minAmount: 1000, minYears: 1 }), ['2'])
})

test('status filters: never, not in 14 or 30 days, repeat, paid since', () => {
  const rows = [
    row({ house_no: 'never' }),
    row({ house_no: 'recent', times: 1, last_sent_at: ago(3) }),
    row({ house_no: 'old', times: 3, last_sent_at: ago(20), paid_since_rupees: 0 }),
    row({ house_no: 'paid', times: 1, last_sent_at: ago(40), paid_since_rupees: 200 }),
  ]
  assert.deepEqual(run(rows, { status: ['never'] }), ['never'])
  assert.deepEqual(run(rows, { status: ['gap14'] }), ['never', 'old', 'paid'])
  assert.deepEqual(run(rows, { status: ['gap30'] }), ['never', 'paid'])
  assert.deepEqual(run(rows, { status: ['repeat'] }), ['old'])
  assert.deepEqual(run(rows, { status: ['paid_since'] }), ['paid'])
  assert.deepEqual(run(rows, { status: ['never', 'repeat'] }), ['never', 'old'])
})

test('groups combine with AND and activeReminderGroups counts the chosen groups', () => {
  const rows = [row({ house_no: '1', owed_rupees: 6000, times: 2, last_sent_at: ago(30) }), row({ house_no: '2', owed_rupees: 6000 })]
  assert.deepEqual(run(rows, { minAmount: 5000, status: ['repeat'] }), ['1'])
  assert.equal(activeReminderGroups(EMPTY_REMINDER_FILTERS), 0)
  assert.equal(activeReminderGroups({ ...EMPTY_REMINDER_FILTERS, roads: ['x'], minAmount: 1000, status: ['never'] }), 3)
})
