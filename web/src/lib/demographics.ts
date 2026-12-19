// The admin Dashboard's gender and age counts, from admin_demographics() (counts only, never names).

export type Gender = 'F' | 'M' | 'O' | 'unknown'
export type Band = 'u18' | '18-39' | '40-59' | '60+' | 'unknown'
export type DemoRow = { gender: string; band: string; n: number }
export type Cell = Record<Gender, number>
export type Summary = {
  total: number
  byGender: Cell
  byBand: Record<Band, Cell & { total: number }>
}

export const BANDS: { v: Band; label: string }[] = [
  { v: 'u18', label: 'Under 18' }, { v: '18-39', label: '18 to 39' }, { v: '40-59', label: '40 to 59' },
  { v: '60+', label: '60 and over' }, { v: 'unknown', label: 'Unknown' },
]

const zero = (): Cell => ({ F: 0, M: 0, O: 0, unknown: 0 })
const GENDERS: string[] = ['F', 'M', 'O']
const BAND_KEYS: string[] = ['u18', '18-39', '40-59', '60+']

/** A label outside the known set counts as unknown rather than being dropped, so totals always add up. */
export function summarize(rows: DemoRow[]): Summary {
  const byBand = Object.fromEntries(BANDS.map((b) => [b.v, { ...zero(), total: 0 }])) as Summary['byBand']
  const s: Summary = { total: 0, byGender: zero(), byBand }
  for (const r of rows) {
    const g = (GENDERS.includes(r.gender) ? r.gender : 'unknown') as Gender
    const b = (BAND_KEYS.includes(r.band) ? r.band : 'unknown') as Band
    s.total += r.n
    s.byGender[g] += r.n
    s.byBand[b][g] += r.n
    s.byBand[b].total += r.n
  }
  return s
}
