import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deleteErrorMessage, rwaSection, groupDocsByYear, initials, localToday, isEventLive, eventEndsOn, buildFeed, eventWhen, isNewPost, sortNotices, validateBearer, validateEvent, validateReportFile, reportPath, reportMime, reportKind, validateImageFile, imagePath } from './rwa.ts'

test('an event is live through its end date, or through its start day when it has no end date', () => {
  assert.equal(eventEndsOn({ starts_on: '2026-12-20', ends_on: null }), '2026-12-20')
  assert.equal(eventEndsOn({ starts_on: '2026-12-20', ends_on: '2026-12-22' }), '2026-12-22')
  assert.equal(isEventLive({ starts_on: '2026-12-20', ends_on: null }, '2026-12-20'), true)
  assert.equal(isEventLive({ starts_on: '2026-12-20', ends_on: null }, '2026-12-21'), false)
  assert.equal(isEventLive({ starts_on: '2026-12-20', ends_on: '2026-12-22' }, '2026-12-22'), true)
  assert.equal(isEventLive({ starts_on: '2026-12-20', ends_on: '2026-12-22' }, '2026-12-23'), false)
})

const ev = (id: string, starts_on: string, ends_on: string | null, created_at: string) =>
  ({ id, title: id, starts_on, starts_at: null, ends_on, place: null, note: null, image_path: null, created_at, show_in_feed: true })
const nt = (id: string, pinned: boolean, created_at: string) => ({ id, title: id, body: 'b', pinned, created_at, image_path: null })

test('buildFeed drops ended events, puts pinned notices first, then newest posted first', () => {
  const feed = buildFeed(
    [ev('gone', '2026-12-10', null, '2026-12-11T00:00:00Z'), ev('ongoing', '2026-12-16', '2026-12-18', '2026-12-12T00:00:00Z'), ev('soon', '2026-12-25', null, '2026-12-17T00:00:00Z')],
    [nt('pinned-old', true, '2026-01-01T00:00:00Z'), nt('recent', false, '2026-12-16T00:00:00Z')],
    '2026-12-18',
  )
  assert.deepEqual(feed.map((p) => p.key), ['notice-pinned-old', 'event-soon', 'notice-recent', 'event-ongoing'])
  assert.deepEqual(feed.map((p) => p.kind), ['notice', 'event', 'notice', 'event'])
})

const ig = (id: string, posted_at: string) => ({ id, caption: null, permalink: 'https://www.instagram.com/p/x/', items: [], posted_at, hidden: false })

test('buildFeed mixes Instagram posts in by time, below pinned notices', () => {
  const feed = buildFeed(
    [ev('a', '2026-12-25', null, '2026-12-17T00:00:00+00:00'), ev('b', '2026-12-25', null, '2026-12-12T00:00:00+00:00')],
    [nt('pin', true, '2026-01-01T00:00:00Z')],
    '2026-12-18',
    [ig('mid', '2026-12-15T00:00:00.000Z')],
  )
  assert.deepEqual(feed.map((p) => p.key), ['notice-pin', 'event-a', 'ig-mid', 'event-b'])
})

test('buildFeed keeps only the newest 20 Instagram posts', () => {
  const rows = Array.from({ length: 25 }, (_, i) => ig(String(i), `2026-11-${String(i + 1).padStart(2, '0')}T00:00:00Z`))
  const feed = buildFeed([], [], '2026-12-18', rows)
  assert.equal(feed.length, 20)
  assert.equal(feed[0].key, 'ig-24')
  assert.equal(feed[19].key, 'ig-5')
})

test('eventWhen shows the date, the time when there is one, and the end date when it differs', () => {
  assert.equal(eventWhen({ starts_on: '2026-12-20', starts_at: '18:30:00', ends_on: null }), '20 Dec 2026, 6:30 pm')
  assert.equal(eventWhen({ starts_on: '2026-12-20', starts_at: null, ends_on: null }), '20 Dec 2026')
  assert.equal(eventWhen({ starts_on: '2026-12-20', starts_at: '09:05', ends_on: '2026-12-20' }), '20 Dec 2026, 9:05 am')
  assert.equal(eventWhen({ starts_on: '2026-12-20', starts_at: '12:00', ends_on: '2026-12-22' }), '20 Dec 2026, 12:00 pm to 22 Dec 2026')
  assert.equal(eventWhen({ starts_on: '2026-12-20', starts_at: '00:15', ends_on: '2026-12-22' }), '20 Dec 2026, 12:15 am to 22 Dec 2026')
})

test('isNewPost is true for a post up to 7 days old', () => {
  const now = new Date('2026-12-18T12:00:00Z')
  assert.equal(isNewPost('2026-12-11T12:00:00Z', now), true)
  assert.equal(isNewPost('2026-12-11T11:59:00Z', now), false)
  assert.equal(isNewPost('2026-12-18T11:00:00Z', now), true)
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

test('validateEvent: title and date needed; time and end date optional but checked', () => {
  const ok = { title: 'AGM', startsOn: '2026-12-20', startsAt: '', endsOn: '', place: '', note: '' }
  assert.equal(validateEvent(ok), null)
  assert.equal(validateEvent({ ...ok, startsAt: '18:30', endsOn: '2026-12-20' }), null)
  assert.equal(validateEvent({ ...ok, title: ' ' }), 'Enter a title.')
  assert.equal(validateEvent({ ...ok, startsOn: '' }), 'Choose the date.')
  assert.equal(validateEvent({ ...ok, startsAt: '6pm' }), 'Enter the time as hours and minutes.')
  assert.equal(validateEvent({ ...ok, endsOn: '2026-12-19' }), 'The end date cannot be before the start date.')
  assert.equal(validateEvent({ ...ok, endsOn: 'soon' }), 'Choose the end date.')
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

test('localToday formats a local date as YYYY-MM-DD with zero padding', () => {
  assert.equal(localToday(new Date(2026, 0, 5, 23, 30)), '2026-01-05')
  assert.equal(localToday(new Date(2026, 11, 18)), '2026-12-18')
})

const doc = (id: string, fy: number, kind: 'audit' | 'other', created: string) =>
  ({ id, fy_year: fy, title: id, storage_path: `${id}.pdf`, kind, created_at: created })

test('groupDocsByYear: newest year first, one audit report per year, other documents newest first', () => {
  const groups = groupDocsByYear([
    doc('minutes-24', 2024, 'other', '2025-01-01T00:00:00Z'),
    doc('audit-25', 2025, 'audit', '2026-05-01T00:00:00Z'),
    doc('bye-laws', 2025, 'other', '2026-06-01T00:00:00Z'),
    doc('agm', 2025, 'other', '2026-07-01T00:00:00Z'),
  ])
  assert.deepEqual(groups.map((g) => g.fy_year), [2025, 2024])
  assert.equal(groups[0].audit?.id, 'audit-25')
  assert.deepEqual(groups[0].others.map((d) => d.id), ['agm', 'bye-laws'])
  assert.equal(groups[1].audit, null)
  assert.deepEqual(groupDocsByYear([]), [])
})

test('initials: first letters of the first two words, upper case', () => {
  assert.equal(initials('Ramachandra V N'), 'RV')
  assert.equal(initials('vinay'), 'V')
  assert.equal(initials('  '), '?')
})

test('rwaSection reads the ?tab= value and falls back to updates', () => {
  assert.equal(rwaSection(null), 'updates')
  assert.equal(rwaSection('committee'), 'committee')
  assert.equal(rwaSection('documents'), 'documents')
  assert.equal(rwaSection('funds'), 'funds')
  assert.equal(rwaSection('anything-else'), 'updates')
})

test('deleting an event that has money recorded against it explains why and what to do', () => {
  const msg = deleteErrorMessage('events', { code: '23503', message: 'update or delete on table "events" violates foreign key constraint "donations_event_id_fkey" on table "donations"' })
  assert.match(msg, /donations|expenses|funds/i)
  assert.match(msg, /close/i)
  assert.doesNotMatch(msg, /violates foreign key/)
})

test('any other delete error is passed through unchanged', () => {
  assert.equal(deleteErrorMessage('notices', { code: '42501', message: 'permission denied' }), 'permission denied')
  assert.equal(deleteErrorMessage('events', { code: '42501', message: 'permission denied' }), 'permission denied')
})

test('buildFeed leaves out a live event that is switched off for the feed, but keeps its neighbours', () => {
  const hidden = { ...ev('funds-only', '2026-12-31', null, '2026-12-20T10:00:00Z'), show_in_feed: false }
  const feed = buildFeed([hidden, ev('shown', '2026-12-31', null, '2026-12-19T10:00:00Z')], [nt('n', false, '2026-12-18T10:00:00Z')], '2026-12-20')
  assert.deepEqual(feed.map((p) => p.key), ['event-shown', 'notice-n'])
})
