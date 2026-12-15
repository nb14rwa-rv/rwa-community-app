import { test } from 'node:test'
import assert from 'node:assert/strict'
import { daysSince, reminderStatus, indexReminders, reminderPhone, REMIND_GAP_DAYS } from './reminders.ts'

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
