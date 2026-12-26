import { PAY_MODE_LABEL, fyLabel, type PayMode } from './fees.ts'
import { formatRupees } from './dashboard.ts'

export const EXPENSE_CATEGORIES = [
  { id: 'stage', label: 'Stage' },
  { id: 'food', label: 'Food' },
  { id: 'sound_light', label: 'Sound and light' },
  { id: 'printing', label: 'Printing' },
  { id: 'decor', label: 'Decor' },
  { id: 'performers', label: 'Performers' },
  { id: 'transport', label: 'Transport' },
  { id: 'supplies', label: 'Supplies' },
  { id: 'other', label: 'Other' },
] as const

export type ExpenseCategory = typeof EXPENSE_CATEGORIES[number]['id']

export const categoryLabel = (id: string): string => EXPENSE_CATEGORIES.find((c) => c.id === id)?.label ?? id

export const DOC_TYPES = [
  { id: 'bill', label: 'Bill' },
  { id: 'voucher', label: 'Voucher' },
  { id: 'quotation', label: 'Quotation' },
  { id: 'estimate', label: 'Estimate' },
  { id: 'purchase_order', label: 'Purchase order' },
  { id: 'other', label: 'Other' },
] as const

export const DESCRIPTION_MIN = 10
export const DESCRIPTION_MAX = 300

/** One row of event_funds_summary(): totals only. event_id is null for the general-funds row. */
export type FundSummary = {
  event_id: string | null
  title: string
  starts_on: string | null
  closed: boolean
  collected: number
  spent: number
  balance: number
  carried: number | null
}

/** Newest event first; general funds last. */
export function sortSummaries(rows: FundSummary[]): FundSummary[] {
  return [...rows].sort((a, b) => {
    if (a.event_id === null) return 1
    if (b.event_id === null) return -1
    return (b.starts_on ?? '').localeCompare(a.starts_on ?? '')
  })
}

/** What a closed event did with its balance, in words. */
export function carriedNote(carried: number | null): string | null {
  if (carried === null) return null
  if (carried === 0) return 'Closed with nothing left to carry.'
  const n = Math.abs(carried).toLocaleString('en-IN')
  return carried > 0 ? `Closed. Rs ${n} carried to general funds.` : `Closed. General funds covered a shortfall of Rs ${n}.`
}

export type ExpenseForm = {
  amount: string
  spentOn: string
  category: string
  description: string
  payee: string
  billNo: string
  pettyCash: boolean
  paidByKind: 'association' | 'volunteer'
  mode: PayMode
  paidByName: string
  reference: string
}

/** The first problem with an expense form, or null. The server re-checks every rule. */
export function validateExpense(f: ExpenseForm, today: string): string | null {
  const amount = Number(f.amount)
  if (!Number.isInteger(amount) || amount <= 0) return 'Enter the amount in whole rupees.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.spentOn)) return 'Choose the date of the spend.'
  if (f.spentOn > today) return 'The date cannot be in the future.'
  if (!EXPENSE_CATEGORIES.some((c) => c.id === f.category)) return 'Choose a category.'
  const d = f.description.trim()
  if (d.length < DESCRIPTION_MIN) return `Say what it was for (at least ${DESCRIPTION_MIN} characters).`
  if (d.length > DESCRIPTION_MAX) return `The description can be at most ${DESCRIPTION_MAX} characters.`
  if (!f.paidByName.trim()) return f.paidByKind === 'volunteer' ? 'Enter the volunteer who paid.' : 'Enter who paid (for example the Treasurer).'
  if (f.paidByKind === 'association' && f.mode !== 'cash' && !f.reference.trim()) return 'Enter the bank reference (UTR).'
  return null
}

export type ReimbursementForm = { paidOn: string; mode: PayMode; paidByName: string; reference: string }

export function validateReimbursement(f: ReimbursementForm, spentOn: string, today: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.paidOn)) return 'Choose the date paid back.'
  if (f.paidOn > today) return 'The date cannot be in the future.'
  if (f.paidOn < spentOn) return 'Paying back cannot be dated before the spend.'
  if (!f.paidByName.trim()) return 'Enter who paid the volunteer back.'
  if (f.mode !== 'cash' && !f.reference.trim()) return 'Enter the bank reference (UTR).'
  return null
}

export type DepositForm = { amount: string; depositedOn: string; reference: string }

export function validateDeposit(f: DepositForm, today: string): string | null {
  const amount = Number(f.amount)
  if (!Number.isInteger(amount) || amount <= 0) return 'Enter the amount in whole rupees.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.depositedOn)) return 'Choose the deposit date.'
  if (f.depositedOn > today) return 'The date cannot be in the future.'
  if (!f.reference.trim()) return 'Enter the deposit slip number or bank reference.'
  return null
}

export type LinkForm = { title: string; docType: string; url: string }

/** Only Drive and Docs links are accepted, over https (the server enforces the same). */
export function isDriveLink(url: string): boolean {
  return /^https:\/\/(drive|docs)\.google\.com\//.test(url.trim())
}

export function validateLink(f: LinkForm): string | null {
  if (!f.title.trim()) return 'Enter a title.'
  if (f.title.trim().length > 120) return 'The title can be at most 120 characters.'
  if (!DOC_TYPES.some((d) => d.id === f.docType)) return 'Choose a document type.'
  if (!isDriveLink(f.url)) return 'Paste a Google Drive or Docs link (https://drive.google.com/...).'
  return null
}

export const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
export const FILE_MAX_BYTES = 10 * 1024 * 1024

/** Same limits as the fund-documents function and add_fund_file (the server is the real check). */
export function validateFile(f: { title: string; docType: string; file: { type: string; size: number } | null }): string | null {
  if (!f.title.trim()) return 'Enter a title.'
  if (f.title.trim().length > 120) return 'The title can be at most 120 characters.'
  if (!DOC_TYPES.some((d) => d.id === f.docType)) return 'Choose a document type.'
  if (!f.file) return 'Choose a file.'
  if (!FILE_TYPES.includes(f.file.type)) return 'Upload a PDF, JPG, PNG or WebP file.'
  if (f.file.size <= 0 || f.file.size > FILE_MAX_BYTES) return 'A file can be 10 MB at most.'
  return null
}

/** A ledger entry from event_ledger(). */
export type LedgerEntry = {
  kind: 'donation' | 'expense' | 'deposit'
  entry_id: string
  entry_date: string
  who: string | null
  detail: string | null
  category: string | null
  amount: number
  method: string
  reference: string | null
  paid_by_kind: 'association' | 'volunteer' | null
  reimbursement: 'pending' | 'paid' | null
  bill_no: string | null
  petty_cash: boolean
  reversed: boolean
  doc_count: number
  expense_id: string | null
  reimbursement_id: string | null
  door: string | null
  received_by: string | null
  payee: string | null
  paid_by_name: string | null
  note: string | null
  reversal_reason: string | null
}

/** An expense with neither a bill number nor an attached document: shown with a small "no bill" tag. */
export function hasNoBill(e: LedgerEntry): boolean {
  return e.kind === 'expense' && !e.reversed && !e.bill_no && e.doc_count === 0
}

/** Expenses that count towards the closing statement's "no bill" line. */
export function noBillSummary(rows: LedgerEntry[]): { count: number; total: number } {
  const list = rows.filter(hasNoBill)
  return { count: list.length, total: list.reduce((s, e) => s + e.amount, 0) }
}

/** One CSV line per ledger entry for the AGM. Values that start with a formula character are neutralised. */
export function ledgerCsv(rows: LedgerEntry[]): string {
  const cell = (v: string | number | boolean | null): string => {
    let s = v === null ? '' : String(v)
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const head = ['Date', 'Type', 'Who', 'Detail', 'Category', 'Amount', 'Method', 'Reference', 'Paid by', 'Reimbursement', 'Bill no', 'Documents', 'Reversed']
  const lines = rows.map((e) => [
    e.entry_date, e.kind, e.who, e.detail, e.category ? categoryLabel(e.category) : '', e.amount, e.method, e.reference,
    e.paid_by_kind ?? '', e.reimbursement ?? '', e.bill_no, e.doc_count, e.reversed ? 'yes' : '',
  ].map(cell).join(','))
  return [head.join(','), ...lines].join('\r\n')
}


export type LedgerFilter = 'all' | 'in' | 'out' | 'banked' | 'payback' | 'nobill'

export const LEDGER_FILTERS: { id: LedgerFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'in', label: 'Money in' },
  { id: 'out', label: 'Money out' },
  { id: 'banked', label: 'Banked' },
  { id: 'payback', label: 'To pay back' },
  { id: 'nobill', label: 'No bill' },
]

/** All keeps reversed entries (greyed); every other filter shows live entries only. */
export function filterLedger(rows: LedgerEntry[], f: LedgerFilter): LedgerEntry[] {
  if (f === 'all') return rows
  return rows.filter((e) => {
    if (e.reversed) return false
    if (f === 'in') return e.kind === 'donation'
    if (f === 'out') return e.kind === 'expense'
    if (f === 'banked') return e.kind === 'deposit'
    if (f === 'payback') return e.kind === 'expense' && e.reimbursement === 'pending'
    return hasNoBill(e)
  })
}

export function filterCounts(rows: LedgerEntry[]): Record<LedgerFilter, number> {
  const out = {} as Record<LedgerFilter, number>
  for (const { id } of LEDGER_FILTERS) out[id] = filterLedger(rows, id).length
  return out
}

/** The rupees in a filter; null for All, where in and out would mix. */
export function filterTotal(rows: LedgerEntry[], f: LedgerFilter): number | null {
  return f === 'all' ? null : filterLedger(rows, f).reduce((s, e) => s + e.amount, 0)
}

/** A card's heading and its small detail line, one fact per item. */
export function entryLines(e: LedgerEntry): { title: string; meta: string[] } {
  const mode = PAY_MODE_LABEL[e.method as PayMode] ?? e.method
  const ref = e.reference ? (e.method === 'cash' ? `Receipt ${e.reference}` : `Ref ${e.reference}`) : null
  const keep = (list: (string | null | undefined)[]) => list.filter((x): x is string => !!x)
  if (e.kind === 'donation') {
    return {
      title: `${e.who ?? 'Donor'}${e.door ? ` · Door ${e.door}` : ''}`,
      meta: keep([mode, ref, e.received_by ? `Received by ${e.received_by}` : null, e.detail, e.note]),
    }
  }
  if (e.kind === 'deposit') return { title: 'Cash deposited to the bank', meta: keep([e.reference ? `Ref ${e.reference}` : null, e.note]) }
  const paidBy = e.paid_by_kind === 'volunteer' ? `Paid by ${e.paid_by_name ?? 'a volunteer'}` : 'Paid by the association'
  return {
    title: e.detail ?? 'Expense',
    meta: keep([e.payee, e.category ? categoryLabel(e.category) : null, e.bill_no ? `Bill ${e.bill_no}` : null, mode, e.reference ? `Ref ${e.reference}` : null, paidBy, e.note]),
  }
}

/** The financial year (April to March) a date falls in, as "2026-27". */
export function fyOf(date: string): string {
  return fyLabel(Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) < 4 ? 1 : 0))
}

export type FundEvent = { id: string; title: string; starts_on: string; funds_closed_on: string | null }

/**
 * The Funds list: general funds, open events with money (in the overview), open events with none yet, and closed
 * events with money by financial year, newest first. `events` comes newest first and keeps that order.
 */
export function groupFunds<R extends { event_id: string | null; closed: boolean }>(overview: R[], events: FundEvent[]) {
  const byId = new Map(overview.map((r) => [r.event_id, r]))
  const open: { event: FundEvent; row: R }[] = []
  const startable: FundEvent[] = []
  const closed: { fy: string; items: { event: FundEvent; row: R }[] }[] = []
  for (const event of events) {
    const row = byId.get(event.id)
    if (!row) { if (!event.funds_closed_on) startable.push(event) }
    else if (!event.funds_closed_on) open.push({ event, row })
    else {
      const fy = fyOf(event.starts_on)
      const group = closed.find((g) => g.fy === fy)
      if (group) group.items.push({ event, row })
      else closed.push({ fy, items: [{ event, row }] })
    }
  }
  closed.sort((a, b) => b.fy.localeCompare(a.fy))
  return { general: byId.get(null) ?? null, open, startable, closed }
}

/** What is waiting on an event's money, in words. Empty when nothing is. */
export function attentionNotes(x: { cash_in_hand: number; open_reimbursement_amount: number; noBill?: number }): string[] {
  const out: string[] = []
  if (x.cash_in_hand > 0) out.push(`${formatRupees(x.cash_in_hand)} cash not banked`)
  if (x.open_reimbursement_amount > 0) out.push(`${formatRupees(x.open_reimbursement_amount)} to pay back`)
  if (x.noBill) out.push(`${x.noBill} without a bill`)
  return out
}
