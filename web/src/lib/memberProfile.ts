import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { resolveShares, type Profile, type ProfileForm } from './profileUtils'
export * from './profileUtils'

/** Loads the occupation and blood group of everyone on a door (household and admins only). Never stored beyond the component. */
export function useMemberProfiles(houseNo: string, enabled: boolean): { byPerson: Record<string, Profile>; reload: () => void } {
  const [byPerson, setByPerson] = useState<Record<string, Profile>>({})
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    supabase.rpc('member_profiles', { p_house_no: houseNo }).then(({ data }) => {
      if (cancelled || !data) return
      const next: Record<string, Profile> = {}
      for (const r of data as Profile[]) next[r.person_id] = r
      setByPerson(next)
    }, () => { /* the cards simply show no profile */ })
    return () => { cancelled = true }
  }, [houseNo, enabled, attempt])

  const reload = useCallback(() => setAttempt((n) => n + 1), [])
  return { byPerson, reload }
}

export async function saveProfile(personId: string, f: ProfileForm, age: number | null): Promise<string | null> {
  const share = resolveShares(f, age)
  const { error } = await supabase.rpc('set_member_profile', {
    p_person_id: personId,
    p_occupation: f.occupation.trim() || null,
    p_blood_group: f.blood || null,
    p_share_occupation: share.shareOcc,
    p_share_blood_donor: share.shareDonor,
  })
  return error ? error.message : null
}
