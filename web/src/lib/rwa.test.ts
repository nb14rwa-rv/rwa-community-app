import { test } from 'node:test'
import assert from 'node:assert/strict'
import { upcomingEvents, sortNotices, validateBearer, validateEvent, validateReportFile, reportPath } from './rwa.ts'

test('upcomingEvents keeps today, drops yesterday, sorts ascending', () => {
  const rows = [{ starts_on: '2026-12-20' }, { starts_on: '2026-12-16' }, { starts_on: '2026-12-17' }]
  assert.deepEqual(upcomingEvents(rows, '2026-12-17').map((r) => r.starts_on), ['2026-12-17', '2026-12-20'])
})

test('sortNotices puts pinned first, then newest first', () => {
  const rows = [
    { id: 'new', pinned: false, created_at: '2026-12-10T00:00:00Z' },
    { id: 'old-pinned', pinned: true, created_at: '2026-01-01T00:00:00Z' },
    { id: 'newer', pinned: false, created_at: '2026-12-15T00:00:00Z' },
  ]
  assert.deepEqual(sortNotices(rows).map((r) => r.id), ['old-pinned', 'newer', 'new'])
})

test('validateBearer: phone optional, name and designation required, bad phone rejected', () => {
  assert.equal(validateBearer({ name: 'A', designation: 'President', phone: '' }), null)
  assert.equal(validateBearer({ name: 'A', designation: 'President', phone: '98765 43210' }), null)
  assert.equal(validateBearer({ name: ' ', designation: 'P', phone: '' }), 'Enter a name.')
  assert.equal(validateBearer({ name: 'A', designation: '', phone: '' }), 'Enter a designation.')
  assert.equal(validateBearer({ name: 'A', designation: 'P', phone: '12345' }), 'Enter a 10-digit mobile number.')
})

test('validateEvent needs a title and a YYYY-MM-DD date', () => {
  const ok = { title: 'AGM', startsOn: '2026-12-20', place: '', note: '' }
  assert.equal(validateEvent(ok), null)
  assert.equal(validateEvent({ ...ok, title: ' ' }), 'Enter a title.')
  assert.equal(validateEvent({ ...ok, startsOn: '' }), 'Choose the date.')
})

test('validateReportFile accepts a PDF up to 5 MB only', () => {
  assert.equal(validateReportFile({ type: 'application/pdf', size: 5242880 }), null)
  assert.equal(validateReportFile({ type: 'application/pdf', size: 5242881 }), 'The file is over 5 MB.')
  assert.equal(validateReportFile({ type: 'image/png', size: 10 }), 'Choose a PDF file.')
})

test('reportPath names the file by financial year and stamp', () => {
  assert.equal(reportPath(2025, 7), 'fy-2025-7.pdf')
})
