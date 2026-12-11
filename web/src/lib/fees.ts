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
}

export function fyLabel(year: number): string {
  return `${year}-${String((year + 1) % 100).padStart(2, '0')}`
}

export function paymentNote(door: string, kind: 'O' | 'T', year: number): string {
  const safe = door.trim().replace(/[^A-Za-z0-9-]+/g, '-')
  return `RWA-${safe}-${kind}-${year}`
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
