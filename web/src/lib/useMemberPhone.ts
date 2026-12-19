import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { PhoneInfo } from './mobileField'

/**
 * The mobile box state for a form about one person. Loads `phone_status` once per person and prefills the box with the
 * number on file (only the person themself or an admin gets the full number). An error leaves `info` null, which hides the box.
 */
export function useMobileInput(personId: string | null): { info: PhoneInfo | null; mobile: string; setMobile: (v: string) => void } {
  const [info, setInfo] = useState<PhoneInfo | null>(null)
  const [mobile, setMobileState] = useState('')
  const [typed, setTyped] = useState(false)

  useEffect(() => {
    setInfo(null)
    if (!personId) return
    let live = true
    supabase.rpc('phone_status', { p_person_id: personId }).then(({ data, error }) => {
      if (!live || error) return
      const row = ((data as PhoneInfo[] | null) ?? [])[0] ?? null
      setInfo(row)
      if (row?.number && !typed) setMobileState(row.number)
    })
    return () => { live = false }
    // `typed` is deliberately not a dependency: typing must not re-fetch.
  }, [personId])

  return { info, mobile, setMobile: (v) => { setTyped(true); setMobileState(v) } }
}
