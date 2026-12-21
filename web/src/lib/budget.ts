// Event budget arithmetic and bands. Pure functions; amounts are whole rupees.

export type BudgetLine = { id: string; category: string; label: string; qty: number; qty_variable_id: string | null; unit_cost: number }
export type Variable = { id: string; name: string; value: number }
export type Band = 'none' | 'ok' | 'near' | 'over'
export type GiftBand = { label: string; min: number; max: number | null }

export const GIFT_BANDS: GiftBand[] = [
  { label: 'Under 500', min: 0, max: 500 },
  { label: '500 to 999', min: 500, max: 1000 },
  { label: '1,000 to 4,999', min: 1000, max: 5000 },
  { label: '5,000 and over', min: 5000, max: null },
]

/** Effective quantity is the linked variable's value (0 if the link dangles), else the line's own quantity. */
export function plannedAmount(line: BudgetLine, vars: Variable[]): number {
  const qty = line.qty_variable_id === null ? line.qty : (vars.find((v) => v.id === line.qty_variable_id)?.value ?? 0)
  return Math.round(qty * line.unit_cost)
}

export function budgetTotal(lines: BudgetLine[], vars: Variable[]): number {
  return lines.reduce((a, l) => a + plannedAmount(l, vars), 0)
}

/** `none` without a budget; `near` from 90% up to and including 100%; `over` above. */
export function spendBand(spent: number, budget: number): Band {
  if (!(budget > 0)) return 'none'
  const p = (spent * 100) / budget
  return p > 100 ? 'over' : p >= 90 ? 'near' : 'ok'
}

/** Integer percent, 0 when whole <= 0 or part < 0. Not clamped above 100 (an overspend shows as over 100). */
export function pctOf(part: number, whole: number): number {
  if (!(whole > 0) || !Number.isFinite(whole) || !Number.isFinite(part) || part < 0) return 0
  return Math.round((part * 100) / whole)
}

export function giftBand(amount: number): string {
  return (GIFT_BANDS.find((b) => amount >= b.min && (b.max === null || amount < b.max)) ?? GIFT_BANDS[0]).label
}

/** Planned vs actual per category, the larger of the two first. */
export function categoryCompare(lines: BudgetLine[], vars: Variable[], actual: { category: string; total: number }[]) {
  const m = new Map<string, { category: string; planned: number; actual: number }>()
  const row = (c: string) => { if (!m.has(c)) m.set(c, { category: c, planned: 0, actual: 0 }); return m.get(c)! }
  for (const l of lines) row(l.category).planned += plannedAmount(l, vars)
  for (const a of actual) row(a.category).actual += a.total
  return [...m.values()].sort((a, b) => Math.max(b.planned, b.actual) - Math.max(a.planned, a.actual))
}
