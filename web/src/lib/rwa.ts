import { normalizeMobile } from './phone.ts'

export const MAX_REPORT_BYTES = 5 * 1024 * 1024

export function validateBearer(f: { name: string; designation: string; phone: string }): string | null {
  if (f.name.trim() === '') return 'Enter a name.'
  if (f.designation.trim() === '') return 'Enter a designation.'
  if (f.phone.trim() !== '' && normalizeMobile(f.phone) === null) return 'Enter a 10-digit mobile number.'
  return null
}

export function validateEvent(f: { title: string; startsOn: string; place: string; note: string }): string | null {
  if (f.title.trim() === '') return 'Enter a title.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.startsOn)) return 'Choose the date.'
  return null
}

/** Events dated today or later, soonest first. `today` is a local YYYY-MM-DD. */
export function upcomingEvents<T extends { starts_on: string }>(rows: T[], today: string): T[] {
  return rows.filter((r) => r.starts_on >= today).sort((a, b) => a.starts_on.localeCompare(b.starts_on))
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
