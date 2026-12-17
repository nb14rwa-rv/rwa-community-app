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

export function validateReportFile(file: { type: string; size: number }): string | null {
  if (file.type !== 'application/pdf') return 'Choose a PDF file.'
  if (file.size > MAX_REPORT_BYTES) return 'The file is over 5 MB.'
  return null
}

export function reportPath(fyYear: number, stamp: number): string {
  return `fy-${fyYear}-${stamp}.pdf`
}
