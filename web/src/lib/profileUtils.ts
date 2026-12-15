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

export type ProfileForm = { occupation: string; blood: string; shareOcc: boolean; shareDonor: boolean }
export const EMPTY_PROFILE: ProfileForm = { occupation: '', blood: '', shareOcc: false, shareDonor: false }
export const toForm = (p?: Profile): ProfileForm => p
  ? { occupation: p.occupation ?? '', blood: p.blood_group ?? '', shareOcc: p.share_occupation, shareDonor: p.share_blood_donor }
  : EMPTY_PROFILE
export const profileTouched = (f: ProfileForm) => f.occupation.trim() !== '' || f.blood !== '' || f.shareOcc || f.shareDonor
