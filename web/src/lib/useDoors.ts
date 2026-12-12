import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { compareDoors } from './households'

let cache: string[] | null = null

/** Door numbers only (public_door_numbers). Empty if it cannot be loaded, so callers must fall back to free text. */
export function useDoors(): string[] {
  const [doors, setDoors] = useState<string[]>(cache ?? [])
  useEffect(() => {
    if (cache) return
    let cancelled = false
    supabase.rpc('public_door_numbers').then(({ data, error }) => {
      if (error || !Array.isArray(data)) return
      cache = (data as string[]).slice().sort(compareDoors)
      if (!cancelled) setDoors(cache)
    }, () => { /* offline: free text still works */ })
    return () => { cancelled = true }
  }, [])
  return doors
}
