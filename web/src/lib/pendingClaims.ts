import { useEffect, useSyncExternalStore } from 'react'
import { supabase } from './supabase'

// How many payment claims wait for an admin. Held in memory only, shared by the nav badge, the alert cards
// and the Admin queue, so confirming a claim updates all of them at once.
let count = 0
const subscribers = new Set<() => void>()
function setCount(n: number) {
  if (n === count) return
  count = n
  subscribers.forEach((f) => f())
}
const subscribe = (f: () => void) => { subscribers.add(f); return () => { subscribers.delete(f) } }

export async function refreshPendingClaims(): Promise<void> {
  const { data, error } = await supabase.rpc('admin_payment_claims')
  if (!error) setCount(Array.isArray(data) ? data.length : 0)
}

/** Admins only (others get 0 and no request). Refreshes on mount, when the page changes (`pathKey`) and when the app regains focus. */
export function usePendingClaimCount(enabled: boolean, pathKey = ''): number {
  const n = useSyncExternalStore(subscribe, () => count)
  useEffect(() => {
    if (!enabled) { setCount(0); return }
    refreshPendingClaims()
    const onVisible = () => { if (document.visibilityState === 'visible') refreshPendingClaims() }
    window.addEventListener('focus', onVisible)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('focus', onVisible)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [enabled, pathKey])
  return enabled ? n : 0
}
