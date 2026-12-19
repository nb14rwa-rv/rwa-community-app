import { BLOOD_GROUPS } from './profileUtils.ts'
import { compareDoors } from './households.ts'

export type AgeBand = 'u18' | '18-39' | '40-59' | '60+'
export type PayStatus = 'paid' | 'unpaid' | 'none'

export type DirPerson = {
  house_no: string
  full_name: string
  phone: string | null
  claimed: boolean
  occupation: string | null
  blood_group: string | null
  age?: number | null
  gender?: string | null
  /** Admin list only: whether any mobile number is on file. Undefined (residents) never matches the No mobile filter. */
  hasMobile?: boolean
}

export type DoorInfo = { house_no: string; main_road: string | null; cross_road: string | null; sub_status: PayStatus }

export type Filters = {
  roads: string[]
  blood: string[]
  professions: string[]
  status: PayStatus[]
  gender: string[]
  ageBands: AgeBand[]
  /** Inclusive; a blank (null) bound is open. */
  ageRange: { min: number | null; max: number | null }
  /** Admins: only people with no mobile number on file. */
  noMobile: boolean
}

export const EMPTY_FILTERS: Filters = { roads: [], blood: [], professions: [], status: [], gender: [], ageBands: [], ageRange: { min: null, max: null }, noMobile: false }

export const doorKey = (houseNo: string) => houseNo.trim().toLowerCase()

export function activeGroups(f: Filters): number {
  const lists = [f.roads, f.blood, f.professions, f.status, f.gender, f.ageBands]
  return lists.filter((g) => g.length > 0).length + (f.ageRange.min !== null || f.ageRange.max !== null ? 1 : 0) + (f.noMobile ? 1 : 0)
}

export function ageRangeError(r: Filters['ageRange']): string | null {
  return r.min !== null && r.max !== null && r.min > r.max ? 'The first age must not be above the second.' : null
}

export function ageBand(age: number | null | undefined): AgeBand | null {
  if (age === null || age === undefined) return null
  if (age < 18) return 'u18'
  if (age < 40) return '18-39'
  if (age < 60) return '40-59'
  return '60+'
}

/** Within a group the choices are OR, across groups AND. An empty group imposes nothing; unknown values never match an active group. */
export function applyFilters(people: DirPerson[], doors: Map<string, DoorInfo>, f: Filters, query: string): DirPerson[] {
  const s = query.trim().toLowerCase()
  const profs = new Set(f.professions.map((p) => p.toLowerCase()))
  return people.filter((p) => {
    const d = doors.get(doorKey(p.house_no))
    if (f.roads.length > 0 && !(d && ((d.main_road && f.roads.includes(d.main_road)) || (d.cross_road && f.roads.includes(d.cross_road))))) return false
    if (f.status.length > 0 && !(d && f.status.includes(d.sub_status))) return false
    if (f.noMobile && p.hasMobile !== false) return false
    if (f.blood.length > 0 && !(p.blood_group && f.blood.includes(p.blood_group))) return false
    if (profs.size > 0 && !(p.occupation && profs.has(p.occupation.trim().toLowerCase()))) return false
    if (f.gender.length > 0 && !(p.gender && f.gender.includes(p.gender))) return false
    if (f.ageBands.length > 0) {
      const b = ageBand(p.age)
      if (!b || !f.ageBands.includes(b)) return false
    }
    if (f.ageRange.min !== null || f.ageRange.max !== null) {
      const a = p.age
      if (a === null || a === undefined) return false
      if (f.ageRange.min !== null && a < f.ageRange.min) return false
      if (f.ageRange.max !== null && a > f.ageRange.max) return false
    }
    if (!s) return true
    return p.house_no.toLowerCase().includes(s) || p.full_name.toLowerCase().includes(s) || (p.occupation ?? '').toLowerCase().includes(s)
  })
}

/** The choices the filter sheet offers, taken from what is actually listed. */
export function filterOptions(people: DirPerson[], doors: DoorInfo[]): { roads: string[]; blood: string[]; professions: string[] } {
  const roads = new Set<string>()
  for (const d of doors) {
    if (d.main_road?.trim()) roads.add(d.main_road.trim())
    if (d.cross_road?.trim()) roads.add(d.cross_road.trim())
  }
  const have = new Set(people.map((p) => p.blood_group).filter(Boolean))
  const profs = new Map<string, string>()
  for (const p of people) {
    const o = p.occupation?.trim()
    if (o && !profs.has(o.toLowerCase())) profs.set(o.toLowerCase(), o)
  }
  return {
    roads: [...roads].sort(compareDoors),
    blood: BLOOD_GROUPS.filter((g) => have.has(g)),
    professions: [...profs.values()].sort((a, b) => a.localeCompare(b)),
  }
}
