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
  billed_rupees: number
  collected_rupees: number
}

/** Mirrors the columns of dashboard_headline(). */
export type Headline = {
  fy_year: number
  fy_billed: number
  fy_collected: number
  outstanding_rupees: number
  outstanding_doors: number
  last_payment_on: string | null
  days_stale: number | null
  doors_nonvacant: number
  doors_with_member: number
  people_total: number
  people_signed_in: number
  signups_7d: number
  doors_with_head: number
  pending_listings: number
  pending_claims: number
  stale_invites: number
  needs_you: number
}

/** Mirrors the columns of dashboard_overdue_doors(). */
export type OverdueDoor = {
  house_no: string
  owed_years: number[]
  total_doors: number
  head_name: string | null
  owed_rupees: number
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

/** Payments older than this many days count as "not entered", not as "not paid". */
export const STALE_AFTER_DAYS = 30

/** A null age means no payment was ever recorded, which is also stale. */
export function isStale(daysStale: number | null): boolean {
  return daysStale === null || daysStale > STALE_AFTER_DAYS
}

/** "Rs 4,68,000" with Indian digit grouping. Non-finite input shows as "Rs 0". */
export function formatRupees(n: number): string {
  if (!Number.isFinite(n)) return 'Rs 0'
  return `Rs ${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Math.trunc(n))}`
}

export type TileTone = 'good' | 'warn' | 'bad' | 'neutral'
/** `short`, `big`, `note` and `progress` are the compact card view; `label`, `value` and `caption` keep the full wording. */
export type HeadlineTile = {
  key: string; label: string; value: string; caption: string; tone: TileTone
  short: string; big: string; note: string; progress: number | null
}
type TileBase = { key: string; label: string; value: string; caption: string; tone: TileTone }

/** The six headline tiles, collections first. All wording and the staleness rule live here so they are tested. */
function baseTiles(h: Headline): TileBase[] {
  const stale = isStale(h.days_stale)
  const collected: TileBase = (() => {
    const label = 'Collected this year'
    if (h.last_payment_on === null) {
      return { key: 'collected', label, value: 'No payments entered', caption: 'Nothing recorded yet', tone: 'warn' }
    }
    if (stale) {
      return {
        key: 'collected', label, tone: 'warn',
        value: `Not entered since ${formatDate(h.last_payment_on)}`,
        caption: `Payments recorded up to ${formatDate(h.last_payment_on)}`,
      }
    }
    if (h.fy_billed <= 0) return { key: 'collected', label, value: 'No charges yet', caption: `${fyLabel(h.fy_year)} has no charges`, tone: 'neutral' }
    return {
      key: 'collected', label, tone: 'neutral',
      value: `${percent(h.fy_collected, h.fy_billed)}%`,
      caption: `${formatRupees(h.fy_collected)} of ${formatRupees(h.fy_billed)} billed for ${fyLabel(h.fy_year)}`,
    }
  })()
  return [
    collected,
    {
      key: 'outstanding', label: 'Outstanding', value: formatRupees(h.outstanding_rupees),
      caption: `${h.outstanding_doors} ${h.outstanding_doors === 1 ? 'door' : 'doors'}, ${fyLabel(OVERDUE_FROM)} to ${fyLabel(h.fy_year - 1)}`
        + (stale ? (h.last_payment_on === null ? ', as entered so far (no payments entered yet)' : `, as entered up to ${formatDate(h.last_payment_on)}`) : ''),
      tone: stale ? 'warn' : h.outstanding_rupees > 0 ? 'bad' : 'good',
    },
    {
      key: 'members', label: 'Doors with a member on file', value: `${h.doors_with_member} / ${h.doors_nonvacant}`,
      caption: `${percent(h.doors_with_member, h.doors_nonvacant)}% of non-vacant doors have a member on file`, tone: 'neutral',
    },
    {
      key: 'signedin', label: 'Signed in', value: `${h.people_signed_in} / ${h.people_total}`,
      caption: `${h.signups_7d} new sign-ups this week`, tone: 'neutral',
    },
    {
      key: 'heads', label: 'Doors with a confirmed head', value: `${h.doors_with_head} / ${h.doors_nonvacant}`,
      caption: 'doors with a confirmed head of family', tone: 'neutral',
    },
    {
      key: 'needs', label: 'Needs you', value: String(h.needs_you),
      caption: `${h.pending_listings} listings, ${h.pending_claims} claims, ${h.stale_invites} expired invites`,
      tone: h.needs_you > 0 ? 'warn' : 'good',
    },
  ]
}

/** Short text for the years a door owes: "2022-23", "2022-23 and 2024-25", or "2021-22 to 2024-25" for a run of three or more. */
export function yearsSummary(years: number[]): string {
  const ys = [...new Set(years)].sort((a, b) => a - b)
  if (ys.length === 0) return ''
  if (ys.length === 1) return fyLabel(ys[0])
  const run = ys.every((y, i) => i === 0 || y === ys[i - 1] + 1)
  if (run && ys.length >= 3) return `${fyLabel(ys[0])} to ${fyLabel(ys[ys.length - 1])}`
  if (ys.length === 2) return `${fyLabel(ys[0])} and ${fyLabel(ys[1])}`
  return ys.map((y) => fyLabel(y)).join(', ')
}

/** Compact card view for each tile: a short label, one big figure, an optional progress bar and one short note. */
export function headlineTiles(h: Headline): HeadlineTile[] {
  const stale = isStale(h.days_stale)
  const view: Record<string, { short: string; big: string; note: string; progress: number | null }> = {
    collected: {
      short: 'Collected',
      big: h.last_payment_on === null ? 'None yet' : stale ? 'Not updated' : h.fy_billed > 0 ? `${percent(h.fy_collected, h.fy_billed)}%` : 'No charges',
      note: h.last_payment_on === null ? 'No payments entered'
        : stale ? `Last entry ${formatDate(h.last_payment_on)}`
        : h.fy_billed > 0 ? `${formatRupees(h.fy_collected)} of ${formatRupees(h.fy_billed)}` : fyLabel(h.fy_year),
      progress: h.last_payment_on !== null && !stale && h.fy_billed > 0 ? percent(h.fy_collected, h.fy_billed) : null,
    },
    outstanding: {
      short: 'Outstanding', big: formatRupees(h.outstanding_rupees),
      note: `${h.outstanding_doors} ${h.outstanding_doors === 1 ? 'door' : 'doors'}${stale ? ' · not up to date' : ''}`, progress: null,
    },
    members: {
      short: 'Members on file', big: `${h.doors_with_member}/${h.doors_nonvacant}`,
      note: `${percent(h.doors_with_member, h.doors_nonvacant)}% of doors`, progress: percent(h.doors_with_member, h.doors_nonvacant),
    },
    signedin: {
      short: 'Signed in', big: `${h.people_signed_in}/${h.people_total}`,
      note: `${h.signups_7d} new this week`, progress: percent(h.people_signed_in, h.people_total),
    },
    heads: {
      short: 'Heads confirmed', big: `${h.doors_with_head}/${h.doors_nonvacant}`,
      note: `${percent(h.doors_with_head, h.doors_nonvacant)}% of doors`, progress: percent(h.doors_with_head, h.doors_nonvacant),
    },
    needs: {
      short: 'Needs you', big: String(h.needs_you),
      note: h.needs_you > 0
        ? [[h.pending_listings, 'listings'], [h.pending_claims, 'claims'], [h.stale_invites, 'invites']]
            .filter(([n]) => (n as number) > 0).map(([n, l]) => `${n} ${l}`).join(' · ')
        : 'All clear',
      progress: null,
    },
  }
  return baseTiles(h).map((t) => ({ ...t, ...view[t.key] }))
}
