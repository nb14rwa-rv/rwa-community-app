export const REMIND_GAP_DAYS = 7

export type ReminderLast = { kind: 'door' | 'group'; house_no: string | null; last_sent_at: string; times: number }

/** Whole calendar days between a timestamp and now (both read in local time). Never negative. */
export function daysSince(iso: string, now: Date = new Date()): number {
  const then = new Date(iso)
  if (Number.isNaN(then.getTime())) return 0
  const a = Date.UTC(then.getFullYear(), then.getMonth(), then.getDate())
  const b = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.max(0, Math.round((b - a) / 86400000))
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** What to show next to a Send button: never sent, or "Last reminded 12 Dec (3 days ago)"; `recent` means ask before sending again. */
export function reminderStatus(lastSentAt: string | null | undefined, now: Date = new Date()): { text: string; recent: boolean; days: number | null } {
  if (!lastSentAt) return { text: 'Not reminded yet', recent: false, days: null }
  const days = daysSince(lastSentAt, now)
  const d = new Date(lastSentAt)
  const ago = days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`
  return { text: `Last reminded ${d.getDate()} ${MONTHS[d.getMonth()]} (${ago})`, recent: days < REMIND_GAP_DAYS, days }
}

/** Index the server rows: door reminders by door number, plus the group's. */
export function indexReminders(rows: ReminderLast[]): { byDoor: Record<string, ReminderLast>; group: ReminderLast | null } {
  const byDoor: Record<string, ReminderLast> = {}
  let group: ReminderLast | null = null
  for (const r of rows) {
    if (r.kind === 'group') group = r
    else if (r.house_no) byDoor[r.house_no] = r
  }
  return { byDoor, group }
}

/** First usable phone from a household's members: the head's first, else anyone's. */
export function reminderPhone(members: { is_head?: boolean; phones?: string[] | null }[]): string | null {
  const usable = (m: { phones?: string[] | null }) => (m.phones ?? []).find((p) => p.trim() !== '') ?? null
  const head = members.find((m) => m.is_head)
  return (head && usable(head)) || members.map(usable).find((p) => p) || null
}

/** One overdue door on the Reminders page, from reminder_worklist(). */
export type WorkRow = {
  house_no: string; main_road: string | null; cross_road: string | null; head_name: string | null
  owed_years: number[]; owed_rupees: number; times: number; last_sent_at: string | null; paid_since_rupees: number
}
export type ReminderStatusFilter = 'never' | 'gap14' | 'gap30' | 'repeat' | 'paid_since'
export type ReminderFilters = { roads: string[]; minYears: number; minAmount: number; status: ReminderStatusFilter[] }
export const EMPTY_REMINDER_FILTERS: ReminderFilters = { roads: [], minYears: 0, minAmount: 0, status: [] }

/** Groups combine with AND; the choices inside the road and status groups combine with OR. "Not reminded in N days" includes never reminded. */
export function applyReminderFilters(rows: WorkRow[], f: ReminderFilters, now: Date = new Date()): WorkRow[] {
  const quiet = (r: WorkRow, days: number) => r.times === 0 || r.last_sent_at === null || daysSince(r.last_sent_at, now) >= days
  const matchStatus = (r: WorkRow, s: ReminderStatusFilter) =>
    s === 'never' ? r.times === 0
    : s === 'gap14' ? quiet(r, 14)
    : s === 'gap30' ? quiet(r, 30)
    : s === 'repeat' ? r.times >= 2
    : r.paid_since_rupees > 0
  return rows.filter((r) =>
    (f.roads.length === 0 || f.roads.some((x) => x === r.main_road || x === r.cross_road))
    && r.owed_years.length >= f.minYears
    && r.owed_rupees >= f.minAmount
    && (f.status.length === 0 || f.status.some((s) => matchStatus(r, s))))
}

/** How many filter groups are in use (for the badge on the Filter button). */
export function activeReminderGroups(f: ReminderFilters): number {
  return (f.roads.length > 0 ? 1 : 0) + (f.minYears > 0 ? 1 : 0) + (f.minAmount > 0 ? 1 : 0) + (f.status.length > 0 ? 1 : 0)
}
