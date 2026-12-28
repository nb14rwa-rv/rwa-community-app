export type Card = {
  house_no: string
  main_road: string | null
  cross_road: string | null
  head_name: string | null
  listed: boolean
  names: string[]
  phones: string[]
  sub_status: 'paid' | 'unpaid' | 'none'
}

export type Member = {
  person_id: string
  full_name: string
  is_head: boolean
  confirmed: boolean
  age: number | null
  dob: string | null
  dob_estimated: boolean
  gender: string | null
  relative_type: string | null
  relative_name: string | null
  phones: string[]
}

const CHUNK = /\d+|\D+/g

/** Natural door order: 9, 10, 13, 13/1A, 91, 91/1, 227/228. */
export function compareDoors(a: string, b: string): number {
  const x = a.match(CHUNK) ?? []
  const y = b.match(CHUNK) ?? []
  const n = Math.min(x.length, y.length)
  for (let i = 0; i < n; i++) {
    const p = x[i]
    const q = y[i]
    const pNum = /^\d/.test(p)
    const qNum = /^\d/.test(q)
    if (pNum && qNum) {
      const d = Number(p) - Number(q)
      if (d !== 0) return d
    } else if (pNum !== qNum) {
      return pNum ? -1 : 1
    } else {
      const c = p.toLowerCase().localeCompare(q.toLowerCase())
      if (c !== 0) return c
    }
  }
  return x.length - y.length
}

export function normaliseDoor(s: string): string {
  return s.toLowerCase().replace(/\s+/g, '').replace(/-/g, '/')
}

/**
 * The two plot numbers of a combined door such as "233/234" (consecutive numbers only), else none.
 * "62/1" and "163/2" are flats, so their base number is not an alias.
 */
function plotNumbers(door: string): string[] {
  const m = /^(\d+)\/(\d+)$/.exec(door)
  return m && Number(m[2]) === Number(m[1]) + 1 ? [m[1], m[2]] : []
}

/**
 * The canonical door from a typed one ("91 a", "13-5c" -> "91A", "13/5C"; "374" -> "374/375"),
 * or null if no such door exists. A door with exactly the typed number wins over a combined one.
 */
export function matchDoor(input: string, doors: readonly string[]): string | null {
  const want = normaliseDoor(input).replace(/&/g, '/')
  if (!want) return null
  return doors.find((d) => normaliseDoor(d) === want)
    ?? doors.find((d) => plotNumbers(normaliseDoor(d)).includes(want))
    ?? null
}

export function roadsLine(card: Card): string {
  return [card.main_road, card.cross_road]
    .filter((r): r is string => !!r && r.trim() !== '')
    .join(' · ')
}

function nameMatches(name: string, tokens: string[]): boolean {
  const words = name.toLowerCase().split(/\s+/).filter(Boolean)
  return tokens.every((t) => words.some((w) => w.startsWith(t)))
}

export function searchCards(cards: Card[], query: string): Card[] {
  const q = query.trim()
  let out: Card[]
  if (q === '') {
    out = cards.filter((c) => c.listed)
  } else {
    const door = normaliseDoor(q)
    const tokens = q.toLowerCase().split(/\s+/).filter(Boolean)
    const digits = q.replace(/\D/g, '')
    const byPhone = digits.length >= 4
    out = cards.filter((c) => {
      if (normaliseDoor(c.house_no).startsWith(door)) return true
      const entries = c.head_name ? [...c.names, c.head_name] : c.names
      if (entries.some((e) => nameMatches(e, tokens))) return true
      return byPhone && c.phones.some((p) => p.replace(/\D/g, '').includes(digits))
    })
  }
  return out.slice().sort((a, b) => compareDoors(a.house_no, b.house_no))
}

export type RoadFilter = { main: string; cross: string }

/** Distinct, naturally ordered road names for one road column ("10th Main", "2nd Cross"). */
export function roadOptions(cards: Card[], key: 'main_road' | 'cross_road'): string[] {
  const set = new Set<string>()
  for (const c of cards) {
    const r = c[key]?.trim()
    if (r) set.add(r)
  }
  return [...set].sort((a, b) => compareDoors(a, b))
}

/** Keep cards on the chosen main and/or cross road. An empty value means no filter on that road. */
export function filterByRoad(cards: Card[], f: RoadFilter): Card[] {
  return cards.filter((c) =>
    (!f.main || c.main_road?.trim() === f.main) && (!f.cross || c.cross_road?.trim() === f.cross))
}
