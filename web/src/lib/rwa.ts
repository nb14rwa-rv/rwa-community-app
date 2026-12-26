import { normalizeMobile } from './phone.ts'

export const MAX_REPORT_BYTES = 5 * 1024 * 1024

export function validateBearer(f: { name: string; designation: string; phone: string }): string | null {
  if (f.name.trim() === '') return 'Enter a name.'
  if (f.designation.trim() === '') return 'Enter a designation.'
  if (f.phone.trim() !== '' && normalizeMobile(f.phone) === null) return 'Enter a 10-digit mobile number.'
  return null
}

export type EventForm = { title: string; startsOn: string; startsAt: string; endsOn: string; place: string; note: string }

export function validateEvent(f: EventForm): string | null {
  if (f.title.trim() === '') return 'Enter a title.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.startsOn)) return 'Choose the date.'
  if (f.startsAt.trim() !== '' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(f.startsAt.trim())) return 'Enter the time as hours and minutes.'
  if (f.endsOn.trim() !== '') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.endsOn)) return 'Choose the end date.'
    if (f.endsOn < f.startsOn) return 'The end date cannot be before the start date.'
  }
  return null
}

export type EventRow = {
  id: string; title: string; starts_on: string; starts_at: string | null; ends_on: string | null
  place: string | null; note: string | null; image_path: string | null; created_at: string
  /** false = the event only anchors funds and is kept out of the feed and Home. */
  show_in_feed: boolean
}
export type NoticeRow = { id: string; title: string; body: string; pinned: boolean; created_at: string; image_path: string | null }
export type IgItem = { type: 'IMAGE' | 'VIDEO'; url: string | null; poster: string | null }
export type IgRow = { id: string; caption: string | null; permalink: string; items: IgItem[]; posted_at: string; hidden: boolean }
export const MAX_IG_POSTS = 20
export type FeedPost =
  | { key: string; kind: 'instagram'; pinned: false; created_at: string; ig: IgRow }
  | { key: string; kind: 'event'; pinned: false; created_at: string; event: EventRow }
  | { key: string; kind: 'notice'; pinned: boolean; created_at: string; notice: NoticeRow }

/** The last day an event is shown: its end date, or its start day when it has none. */
export function eventEndsOn(e: { starts_on: string; ends_on: string | null }): string {
  return e.ends_on ?? e.starts_on
}

/** Still shown today (`today` is a local YYYY-MM-DD). */
export function isEventLive(e: { starts_on: string; ends_on: string | null }, today: string): boolean {
  return eventEndsOn(e) >= today
}

/** The feed: live events, all notices and the newest Instagram posts; pinned notices first, then newest posted first. */
export function buildFeed(events: EventRow[], notices: NoticeRow[], today: string, ig: IgRow[] = []): FeedPost[] {
  const posts: FeedPost[] = [
    ...events.filter((e) => e.show_in_feed && isEventLive(e, today)).map((event): FeedPost => ({ key: `event-${event.id}`, kind: 'event', pinned: false, created_at: event.created_at, event })),
    ...notices.map((notice): FeedPost => ({ key: `notice-${notice.id}`, kind: 'notice', pinned: notice.pinned, created_at: notice.created_at, notice })),
    ...[...ig].sort((a, b) => Date.parse(b.posted_at) - Date.parse(a.posted_at)).slice(0, MAX_IG_POSTS)
      .map((row): FeedPost => ({ key: `ig-${row.id}`, kind: 'instagram', pinned: false, created_at: row.posted_at, ig: row })),
  ]
  // Compared as times: the database and Instagram write the same instant differently.
  return posts.sort((a, b) => Number(b.pinned) - Number(a.pinned) || Date.parse(b.created_at) - Date.parse(a.created_at))
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
function dateText(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : iso
}
function timeText(t: string): string {
  const m = /^(\d{2}):(\d{2})/.exec(t)
  if (!m) return t
  const h = Number(m[1])
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? 'am' : 'pm'}`
}

/** "20 Dec 2026, 6:30 pm" or "20 Dec 2026, 6:30 pm to 22 Dec 2026". */
export function eventWhen(e: { starts_on: string; starts_at: string | null; ends_on: string | null }): string {
  const start = e.starts_at ? `${dateText(e.starts_on)}, ${timeText(e.starts_at)}` : dateText(e.starts_on)
  return e.ends_on && e.ends_on !== e.starts_on ? `${start} to ${dateText(e.ends_on)}` : start
}

/** Posted in the last 7 days. */
export function isNewPost(createdAt: string, now: Date): boolean {
  return now.getTime() - new Date(createdAt).getTime() <= 7 * 86_400_000
}

/** Pinned notices first, then newest first. */
export function sortNotices<T extends { pinned: boolean; created_at: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.created_at.localeCompare(a.created_at))
}

const REPORT_TYPES: Record<string, { mime: string; kind: 'PDF' | 'Word' | 'Excel' }> = {
  pdf: { mime: 'application/pdf', kind: 'PDF' },
  doc: { mime: 'application/msword', kind: 'Word' },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', kind: 'Word' },
  xls: { mime: 'application/vnd.ms-excel', kind: 'Excel' },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', kind: 'Excel' },
}

/** Lower-case extension after the last dot, or '' when there is none. */
function extOf(name: string): string {
  const i = name.lastIndexOf('.')
  return i < 0 ? '' : name.slice(i + 1).toLowerCase()
}

/** Browsers often report no type for Word and Excel files, so the extension decides. */
export function reportMime(name: string): string | null {
  return REPORT_TYPES[extOf(name)]?.mime ?? null
}

export function reportKind(name: string): 'PDF' | 'Word' | 'Excel' | null {
  return REPORT_TYPES[extOf(name)]?.kind ?? null
}

export function validateReportFile(file: { name: string; size: number }): string | null {
  if (reportMime(file.name) === null) return 'Choose a PDF, Word or Excel file.'
  if (file.size > MAX_REPORT_BYTES) return 'The file is over 5 MB.'
  return null
}

export function reportPath(fyYear: number, stamp: number, fileName: string): string {
  return `fy-${fyYear}-${stamp}.${extOf(fileName)}`
}

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024

/** Pictures are resized to JPEG in the browser before upload, so the limit here is on what the person picks. */
export function validateImageFile(file: { type: string; size: number }): string | null {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return 'Choose a JPEG, PNG or WebP image.'
  if (file.size > MAX_IMAGE_BYTES) return 'The image is over 10 MB.'
  return null
}

export function imagePath(folder: string, id: string): string {
  return `${folder}/${id}.jpg`
}

/** A local YYYY-MM-DD (what the date inputs and event dates use). */
export function localToday(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export type DocRow = { id: string; fy_year: number; title: string; storage_path: string; kind: 'audit' | 'other'; created_at: string }
export type YearDocs = { fy_year: number; audit: DocRow | null; others: DocRow[] }

/** Documents grouped by financial year, newest year first; per year the audit report (or null) and the other documents newest first. */
export function groupDocsByYear(rows: DocRow[]): YearDocs[] {
  const years = new Map<number, YearDocs>()
  for (const r of rows) {
    const g = years.get(r.fy_year) ?? { fy_year: r.fy_year, audit: null, others: [] }
    if (r.kind === 'audit') g.audit = r
    else g.others.push(r)
    years.set(r.fy_year, g)
  }
  return [...years.values()]
    .map((g) => ({ ...g, others: g.others.sort((a, b) => b.created_at.localeCompare(a.created_at)) }))
    .sort((a, b) => b.fy_year - a.fy_year)
}

/** Up to two capital letters from a name, for a photo placeholder. */
export function initials(name: string): string {
  const letters = name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('')
  return letters || '?'
}

export type RwaSection = 'updates' | 'committee' | 'documents' | 'funds'

/** Which part of the RWA tab to show, from ?tab=; the feed is the default. */
export function rwaSection(value: string | null): RwaSection {
  return value === 'committee' || value === 'documents' || value === 'funds' ? value : 'updates'
}

/** A readable reason when deleting an event or notice fails. An event with donations or expenses against it cannot be deleted (the funds ledger is append-only); close its funds instead. */
export function deleteErrorMessage(table: 'events' | 'notices', err: { code?: string; message: string }): string {
  if (table === 'events' && err.code === '23503') {
    return 'This event has donations or expenses recorded against it, so it cannot be deleted. Close its funds in Event funds instead; the event then drops out of the donation form.'
  }
  return err.message
}
