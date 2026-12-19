// Date of birth rules. A dob is 'YYYY-MM-DD'. Age is always derived from it, never typed in.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MAX_AGE = 130

export type DobInput = { mode: 'date' | 'year'; date: string; year: string }
export const EMPTY_DOB: DobInput = { mode: 'date', date: '', year: '' }

type Ymd = { y: number; m: number; d: number }

/** Parses a real calendar date; null for anything else (including 2026-02-30). */
function parse(dob: string): Ymd | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob)
  if (!m) return null
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3])
  const t = new Date(y, mo - 1, d)
  if (t.getFullYear() !== y || t.getMonth() !== mo - 1 || t.getDate() !== d) return null
  return { y, m: mo, d }
}

const todayYmd = (today: Date): Ymd => ({ y: today.getFullYear(), m: today.getMonth() + 1, d: today.getDate() })
const cmp = (a: Ymd, b: Ymd) => a.y - b.y || a.m - b.m || a.d - b.d

/** Completed years. A 29 Feb birthday counts as passed on 1 Mar in a non-leap year, as Postgres age() does. */
export function ageFromDob(dob: string | null, today: Date = new Date()): number | null {
  if (!dob) return null
  const b = parse(dob)
  if (!b) return null
  const t = todayYmd(today)
  let years = t.y - b.y
  if (t.m < b.m || (t.m === b.m && t.d < b.d)) years -= 1
  return years
}

export function dobLabel(dob: string | null, estimated: boolean): string | null {
  if (!dob) return null
  const b = parse(dob)
  if (!b) return null
  return estimated ? `about ${b.y}` : `${b.d} ${MONTHS[b.m - 1]} ${b.y}`
}

/** '1984' becomes '1984-01-01'; null unless a 4-digit year from 130 years ago up to this year. */
export function dobFromYear(year: string, today: Date = new Date()): string | null {
  if (!/^\d{4}$/.test(year)) return null
  const y = Number(year)
  const thisYear = today.getFullYear()
  if (y > thisYear || y < thisYear - MAX_AGE) return null
  return `${year}-01-01`
}

export function dobError(dob: string, today: Date = new Date()): string | null {
  const b = parse(dob)
  if (!b) return 'Enter a valid date.'
  const t = todayYmd(today)
  if (cmp(b, t) > 0) return 'Date of birth cannot be in the future.'
  if (cmp(b, { y: t.y - MAX_AGE, m: t.m, d: t.d }) < 0) return 'Date of birth is too far back.'
  return null
}

/** An estimated date reopens in year mode, so saving it untouched keeps it estimated. */
export function initialDobInput(dob: string | null, estimated: boolean): DobInput {
  if (!dob) return EMPTY_DOB
  return estimated ? { mode: 'year', date: '', year: dob.slice(0, 4) } : { mode: 'date', date: dob, year: '' }
}

export function dobFromInput(i: DobInput, today: Date = new Date()): { dob: string | null; estimated: boolean; error: string | null } {
  if (i.mode === 'year') {
    if (i.year.trim() === '') return { dob: null, estimated: false, error: null }
    const dob = dobFromYear(i.year.trim(), today)
    return dob ? { dob, estimated: true, error: null } : { dob: null, estimated: false, error: 'Enter a 4-digit year, not in the future.' }
  }
  if (i.date.trim() === '') return { dob: null, estimated: false, error: null }
  const error = dobError(i.date, today)
  return { dob: error ? null : i.date, estimated: false, error }
}
