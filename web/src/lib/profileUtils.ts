export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const
export type BloodGroup = (typeof BLOOD_GROUPS)[number]

export type Profile = {
  person_id: string
  occupation: string | null
  blood_group: string | null
  share_occupation: boolean
  share_blood_donor: boolean
}

/** What the household has not filled in yet: adults with neither an occupation nor a blood group recorded. */
export function profileGaps(people: { person_id: string; age: number | null }[], profiles: Record<string, Profile>): string[] {
  return people
    .filter((p) => p.age !== null && p.age >= 18)
    .filter((p) => { const x = profiles[p.person_id]; return !x || (!x.occupation && !x.blood_group) })
    .map((p) => p.person_id)
}

/** The directory filter: a blood-group chip narrows to opted-in donors of that group; nothing selected shows everyone. */
export function filterDirectory<T extends { blood_group?: string | null; house_no: string; full_name: string; occupation?: string | null }>(
  rows: T[], query: string, group: string,
): T[] {
  const s = query.trim().toLowerCase()
  return rows.filter((r) => {
    if (group && r.blood_group !== group) return false
    if (!s) return true
    return r.house_no.toLowerCase().includes(s) || r.full_name.toLowerCase().includes(s) || (r.occupation ?? '').toLowerCase().includes(s)
  })
}

/** One group per door (case and spacing ignored), doors in numeric order, members by name. */
export function groupByHouse<T extends { house_no: string; full_name: string }>(rows: T[]): { house_no: string; members: T[] }[] {
  const groups = new Map<string, { house_no: string; members: T[] }>()
  for (const r of rows) {
    const key = r.house_no.trim().toLowerCase()
    const g = groups.get(key)
    if (g) g.members.push(r)
    else groups.set(key, { house_no: r.house_no.trim(), members: [r] })
  }
  const out = [...groups.values()]
  for (const g of out) g.members.sort((a, b) => a.full_name.localeCompare(b.full_name))
  return out.sort((a, b) => a.house_no.localeCompare(b.house_no, undefined, { numeric: true }))
}

export type ProfileForm = { occupation: string; blood: string; shareOcc: boolean; shareDonor: boolean; occTouched: boolean; donorTouched: boolean }
export const EMPTY_PROFILE: ProfileForm = { occupation: '', blood: '', shareOcc: false, shareDonor: false, occTouched: false, donorTouched: false }

/** A saved profile keeps exactly what was saved; a blank one starts untouched so sharing switches on by itself as values go in. */
export const toForm = (p?: Profile): ProfileForm => p && (p.occupation || p.blood_group)
  ? { occupation: p.occupation ?? '', blood: p.blood_group ?? '', shareOcc: p.share_occupation, shareDonor: p.share_blood_donor, occTouched: true, donorTouched: true }
  : EMPTY_PROFILE

export const profileTouched = (f: ProfileForm) => f.occupation.trim() !== '' || f.blood !== ''

/** Why the donor box cannot be ticked, or null when it can: a blood group is needed, and a person known to be under 18 cannot be listed. */
export function donorBlocker(f: ProfileForm, age: number | null): string | null {
  if (!f.blood) return 'Choose a blood group first.'
  if (age !== null && age < 18) return 'People under 18 cannot be listed as blood donors.'
  return null
}

/**
 * What the two sharing boxes mean right now. Until a person ticks or unticks a box themselves, it follows the value:
 * filled in means ticked (a known minor never is). Once touched, the person's choice stands.
 */
export function resolveShares(f: ProfileForm, age: number | null): { shareOcc: boolean; shareDonor: boolean } {
  const occ = f.occupation.trim() !== '' && (f.occTouched ? f.shareOcc : true)
  const donor = donorBlocker(f, age) === null && (f.donorTouched ? f.shareDonor : true)
  return { shareOcc: occ, shareDonor: donor }
}
