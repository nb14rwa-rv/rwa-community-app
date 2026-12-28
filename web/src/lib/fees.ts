export type FeeRow = {
  person_id: string
  full_name: string
  fee_type: 'membership' | 'subscription'
  year: number
  amount: number
  paid_amount: number
  paid: boolean
  payer_kind: 'O' | 'T' | null
  house_no: string
  receipt_no: string | null
  paid_on: string | null
}

export function fyLabel(year: number): string {
  return `${year}-${String((year + 1) % 100).padStart(2, '0')}`
}

export function paymentNote(door: string, kind: 'O' | 'T', year: number): string {
  const safe = door.trim().replace(/[^A-Za-z0-9-]+/g, '-')
  return `RWA-${safe}-${kind}-${year}`
}

/** One note for a combined payment, e.g. RWA-91A-O-2025-2026, with LM when a life-membership fee is included. */
export function combinedPaymentNote(door: string, kind: 'O' | 'T', rows: Pick<FeeRow, 'year' | 'fee_type'>[]): string {
  const years = [...new Set(rows.map((r) => r.year))].sort((a, b) => a - b)
  const lm = rows.some((r) => r.fee_type === 'membership') ? '-LM' : ''
  const safe = door.trim().replace(/[^A-Za-z0-9-]+/g, '-')
  return `RWA-${safe}-${kind}${lm}-${years.join('-')}`
}

export function upiUri(p: { vpa: string; payee: string; amount: number; note: string }): string {
  return (
    `upi://pay?pa=${p.vpa}` +
    `&pn=${encodeURIComponent(p.payee)}` +
    `&am=${p.amount.toFixed(2)}` +
    `&cu=INR` +
    `&tn=${encodeURIComponent(p.note)}`
  )
}

/**
 * UPI apps reportedly refuse a payment above Rs 2,000 to a non-merchant id when the QR is picked from the
 * gallery rather than scanned with the camera.
 */
export function savedQrMayBeRefused(amount: number): boolean {
  return amount > 2000
}

/** A base64 data URL as a File. Decoded here (not fetched) so it can be shared straight from a tap. */
export function dataUrlToFile(url: string, name: string): File {
  const [head, body] = url.split(',')
  const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0))
  return new File([bytes], name, { type: head.slice('data:'.length).split(';')[0] })
}

export function dueAmount(r: FeeRow): number {
  return Math.max(0, r.amount - r.paid_amount)
}

export function outstandingTotal(rows: FeeRow[]): number {
  return rows.reduce((sum, r) => (r.paid ? sum : sum + dueAmount(r)), 0)
}

export function groupByPerson(
  rows: FeeRow[],
): { person_id: string; full_name: string; payer_kind: 'O' | 'T'; years: FeeRow[] }[] {
  const map = new Map<
    string,
    { person_id: string; full_name: string; payer_kind: 'O' | 'T'; years: FeeRow[] }
  >()
  for (const r of rows) {
    let g = map.get(r.person_id)
    if (!g) {
      g = { person_id: r.person_id, full_name: r.full_name, payer_kind: r.payer_kind ?? 'O', years: [] }
      map.set(r.person_id, g)
    }
    g.years.push(r)
  }
  const out = [...map.values()]
  for (const g of out) g.years.sort((a, b) => b.year - a.year)
  out.sort((a, b) => a.full_name.localeCompare(b.full_name))
  return out
}

/** People at a door who still owe something, with the total due. Used by the quick record-payment sheet. */
export function payersWithDues(rows: FeeRow[]): { person_id: string; full_name: string; payer_kind: 'O' | 'T'; due: number }[] {
  return groupByPerson(rows)
    .map((g) => ({ person_id: g.person_id, full_name: g.full_name, payer_kind: g.payer_kind, due: personOutstanding(g.years) }))
    .filter((p) => p.due > 0)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  if (!m) return iso
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1] ?? ''} ${m[1]}`
}

/** Muted detail for a paid line: manual receipt number(s) and payment date. Display only. */
export function paidDetail(r: FeeRow): string | null {
  const no = r.receipt_no?.trim() || null
  const date = r.paid_on ? formatDate(r.paid_on) : null
  if (no) {
    const label = `${no.includes(', ') ? 'Receipts' : 'Receipt'} ${no}`
    return date ? `${label} \u00b7 ${date}` : label
  }
  return date ? `Paid on ${date}` : null
}

/** What one person still owes (unpaid rows only). */
export function personOutstanding(years: FeeRow[]): number {
  return outstandingTotal(years)
}

export function reminderMessage(o: { firstName: string; houseNo: string; due: number; appUrl: string }): string {
  return (
    `Hi ${o.firstName}, a gentle reminder from the Nagarabhavi 2nd Stage 14th Block RWA: ` +
    `your subscription dues of Rs ${o.due} for door ${o.houseNo} are pending. ` +
    `Pay by UPI and tap "I've paid" here: ${o.appUrl}/?no=${encodeURIComponent(o.houseNo)}\nThank you.`
  )
}

/**
 * WhatsApp link with the text pre-filled. Phones use wa.me (opens the app); desktops use WhatsApp Web.
 * Without a usable number the admin picks the chat (web: send?text=, phone: wa.me/?text=).
 */
export function reminderUrl(phone: string | null | undefined, text: string, mobile: boolean): string {
  let digits = (phone ?? '').replace(/\D/g, '')
  if (digits.length === 10) digits = '91' + digits
  if (digits.length < 11) digits = ''
  const q = `text=${encodeURIComponent(text)}`
  if (mobile) return `https://wa.me/${digits}?${q}`
  return `https://web.whatsapp.com/send?${digits ? `phone=${digits}&` : ''}${q}`
}

/** iPadOS 13+ Safari reports a Macintosh user agent, so a Mac with touch is an iPad. */
export function isMobileDevice(ua: string, maxTouchPoints = 0): boolean {
  return /Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1)
}

export type PayMode ='upi' | 'bank_transfer' | 'cash'
export type PaymentForm = { amount: string; mode: PayMode; paidOn: string; reference: string; receiptNo: string; receivedBy: string }

/** Mirrors record_payment's rules so the form can explain a problem before the server does. */
export function validatePayment(f: PaymentForm, due: number, today: string): string | null {
  const amount = Number(f.amount)
  if (!Number.isInteger(amount) || amount <= 0) return 'Enter the amount in whole rupees.'
  if (amount > due) return `The amount is more than the dues (Rs ${due}).`
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.paidOn)) return 'Choose the payment date.'
  if (f.paidOn > today) return 'The payment date cannot be in the future.'
  if (f.mode === 'cash') {
    if (!f.receiptNo.trim()) return 'Enter the paper receipt number.'
    if (!f.receivedBy.trim()) return 'Enter who received the cash.'
  } else if (!f.reference.trim()) {
    return 'Enter the bank reference (UTR).'
  }
  return null
}

export const PAY_MODE_LABEL: Record<PayMode, string> = { upi: 'UPI', bank_transfer: 'Bank transfer', cash: 'Cash' }

export type PaymentRow = {
  batch_id: string | null
  amount: number
  method: string
  reference: string | null
  receipt_no: string | null
  received_by_name: string | null
  paid_on: string
  reverses_payment_id: string | null
  id: string
}
export type PaymentBatch = { batch_id: string; amount: number; method: string; detail: string; paid_on: string; reversed: boolean }

/** Group a person's payment rows into one line per payment, marking those already reversed. */
export function groupPaymentBatches(rows: PaymentRow[]): PaymentBatch[] {
  const reversed = new Set(rows.filter((r) => r.reverses_payment_id).map((r) => r.reverses_payment_id as string))
  const map = new Map<string, PaymentBatch>()
  for (const r of rows) {
    if (r.reverses_payment_id || !r.batch_id || r.amount <= 0) continue
    const b = map.get(r.batch_id)
    const isRev = reversed.has(r.id)
    if (b) { b.amount += r.amount; b.reversed = b.reversed || isRev; continue }
    const detail = r.method === 'cash'
      ? `Receipt ${r.receipt_no ?? ''}${r.received_by_name ? `, received by ${r.received_by_name}` : ''}`
      : `Ref ${r.reference ?? ''}`
    map.set(r.batch_id, { batch_id: r.batch_id, amount: r.amount, method: r.method, detail, paid_on: r.paid_on, reversed: isRev })
  }
  return [...map.values()].sort((a, b) => b.paid_on.localeCompare(a.paid_on))
}
