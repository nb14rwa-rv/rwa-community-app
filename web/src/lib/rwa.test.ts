import { test } from 'node:test'
import assert from 'node:assert/strict'
import { upcomingEvents, sortNotices, validateBearer, validateEvent, validateReportFile, reportPath, reportMime, reportKind, validateImageFile, imagePath } from './rwa.ts'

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

test('validateReportFile accepts PDF, Word and Excel files up to 5 MB, judged by extension', () => {
  for (const name of ['a.pdf', 'a.DOC', 'a.docx', 'a.xls', 'Balance Sheet.XLSX']) {
    assert.equal(validateReportFile({ name, size: 5242880 }), null, name)
  }
  assert.equal(validateReportFile({ name: 'a.pdf', size: 5242881 }), 'The file is over 5 MB.')
  assert.equal(validateReportFile({ name: 'a.png', size: 10 }), 'Choose a PDF, Word or Excel file.')
  assert.equal(validateReportFile({ name: 'pdf', size: 10 }), 'Choose a PDF, Word or Excel file.')
})

test('reportMime and reportKind map the extension', () => {
  assert.equal(reportMime('x.xlsx'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  assert.equal(reportMime('x.doc'), 'application/msword')
  assert.equal(reportMime('x.txt'), null)
  assert.equal(reportKind('fy-2025-7.pdf'), 'PDF')
  assert.equal(reportKind('fy-2025-7.docx'), 'Word')
  assert.equal(reportKind('fy-2025-7.xls'), 'Excel')
})

test('reportPath keeps the original extension, lower-cased', () => {
  assert.equal(reportPath(2025, 7, 'Report.DOCX'), 'fy-2025-7.docx')
  assert.equal(reportPath(2025, 7, 'a.pdf'), 'fy-2025-7.pdf')
})

test('validateImageFile accepts JPEG, PNG or WebP up to 10 MB before resizing', () => {
  assert.equal(validateImageFile({ type: 'image/jpeg', size: 10485760 }), null)
  assert.equal(validateImageFile({ type: 'image/webp', size: 1 }), null)
  assert.equal(validateImageFile({ type: 'application/pdf', size: 1 }), 'Choose a JPEG, PNG or WebP image.')
  assert.equal(validateImageFile({ type: 'image/png', size: 10485761 }), 'The image is over 10 MB.')
})

test('imagePath puts the picture in a folder by what it belongs to', () => {
  assert.equal(imagePath('notices', 'abc'), 'notices/abc.jpg')
})
