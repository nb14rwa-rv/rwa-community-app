import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { ClaimRow } from './claims'

/** One door's payment claims, in component state only (never stored). A failure leaves the list empty; the page still works. */
export function useHouseholdClaims(houseNo: string) {
  const [claims, setClaims] = useState<ClaimRow[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    supabase.rpc('household_payment_claims', { p_house_no: houseNo }).then(({ data, error }) => {
      if (cancelled) return
      if (error) { setClaims([]); setStatus('error'); return }
      setClaims((data as ClaimRow[] | null) ?? [])
      setStatus('ready')
    })
    return () => { cancelled = true }
  }, [houseNo, attempt])

  const reload = useCallback(() => setAttempt((n) => n + 1), [])
  return { claims, status, reload }
}

export type HouseholdClaims = ReturnType<typeof useHouseholdClaims>
