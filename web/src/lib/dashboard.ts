import { fyLabel, formatDate } from './fees.ts'

/** Mirrors the columns of dashboard_overview(). */
export type Overview = {
  members_lm: number
  members_am: number
  doors_total: number
  doors_occupied: number
  doors_vacant: number
  doors_unknown: number
  doors_disputed: number
}

/** Mirrors the columns of dashboard_collections(). */
export type YearCollection = {
  year: number
  charged: number
  paid: number
}

/** Mirrors the columns of dashboard_overdue_doors(). */
export type OverdueDoor = {
  house_no: string
  owed_years: number[]
  total_doors: number
}

/** Financial-year range the overdue ranking covers. The UI labels and the RPC call both use these. */
export const OVERDUE_FROM = 2021
export const OVERDUE_TO = 2024

/** Distinct years in rows that are later than last, ascending. */
export function yearsAfter(rows: { year: number }[], last: number): number[] {
  return [...new Set(rows.map((r) => r.year).filter((y) => y > last))].sort((a, b) => a - b)
}

/** Integer percent, rounded half up, clamped to 0..100. 0 when whole <= 0. */
export function percent(part: number, whole: number): number {
  if (!(whole > 0) || !Number.isFinite(whole) || !Number.isFinite(part)) return 0
  const p = Math.round((part * 100) / whole)
  return Math.min(100, Math.max(0, p))
}

/** Slices of one full turn (0 to 1). Negative or non-finite values count as 0. */
export function donutSlices(values: number[]): { start: number; length: number }[] {
  const clean = values.map((v) => (Number.isFinite(v) && v > 0 ? v : 0))
  const total = clean.reduce((a, v) => a + v, 0)
  if (total <= 0) return []
  let start = 0
  return clean.map((v) => {
    const length = v / total
    const slice = { start, length }
    start += length
    return slice
  })
}

/** Generic reminder for the WhatsApp group. Never names a door or a person. */
export function reminderForGroup(opts: {
  fromYear: number
  toYear: number
  recordedUntil: string | null
}): string {
  const lo = Math.min(opts.fromYear, opts.toYear)
  const hi = Math.max(opts.fromYear, opts.toYear)
  const span = lo === hi ? fyLabel(lo) : `${fyLabel(lo)} to ${fyLabel(hi)}`
  const lines = [
    'Dear residents,',
    '',
    `A gentle reminder: RWA subscription for ${span} is pending for some houses.`,
    'Please open the app, go to your RWA subscription tab, and see the amount and QR for your house.',
  ]
  if (opts.recordedUntil) {
    lines.push('', `Payments recorded up to ${formatDate(opts.recordedUntil)}.`)
  }
  lines.push('', 'If you have already paid, please ignore this message. Thank you.')
  return lines.join('\n')
}

/** One-to-one reminder for a single door, listing each pending year. */
export function reminderForDoor(door: string, years: number[]): string {
  const sorted = [...new Set(years)].sort((a, b) => a - b)
  const list = sorted.length ? sorted.map((y) => fyLabel(y)).join(', ') : 'pending subscription'
  return [
    'Dear resident,',
    '',
    `This is a one-to-one reminder: the RWA subscription for door ${door} ${sorted.length ? `is pending for ${list}` : `has a ${list}`}.`,
    'Please open the app, go to your RWA subscription tab, and see the amount and QR.',
    '',
    'If you have already paid, please let us know the date so we can check. Thank you.',
  ].join('\n')
}
