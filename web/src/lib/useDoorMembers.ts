import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'

export type MemberType = 'LM' | 'AM'

/** Admin only: which people on a door hold an active RWA membership, so the Family tab can tell the family is already registered. */
export function useDoorMembers(personIds: string[], enabled: boolean): { byPerson: Record<string, MemberType>; reload: () => void } {
  const [byPerson, setByPerson] = useState<Record<string, MemberType>>({})
  const [attempt, setAttempt] = useState(0)
  const key = personIds.join(',')

  useEffect(() => {
    if (!enabled || key === '') return
    let cancelled = false
    supabase.from('rwa_memberships').select('person_id, type').in('person_id', key.split(',')).is('ended_on', null)
      .then(({ data }) => {
        if (cancelled || !data) return
        const next: Record<string, MemberType> = {}
        for (const r of data as { person_id: string; type: MemberType }[]) next[r.person_id] = r.type
        setByPerson(next)
      }, () => { /* the button just stays on its safe default */ })
    return () => { cancelled = true }
  }, [key, enabled, attempt])

  const reload = useCallback(() => setAttempt((n) => n + 1), [])
  return { byPerson, reload }
}
