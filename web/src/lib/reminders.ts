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
