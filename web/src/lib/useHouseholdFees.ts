import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { FeeRow } from './fees'

type State = {
  access: 'checking' | 'yes' | 'no'
  rows: FeeRow[]
  recordedUntil: string | null
  status: 'loading' | 'ready' | 'error'
  error: string | null
}

const INITIAL: State = { access: 'checking', rows: [], recordedUntil: null, status: 'loading', error: null }
const FALLBACK = 'Could not load the details.'

/** Loads one household's fee rows into component state only (never stored). Mount it keyed by door so a new door starts fresh. */
export function useHouseholdFees(houseNo: string) {
  const [state, setState] = useState<State>(INITIAL)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    const fail = (message: string) => {
      if (cancelled) return
      setState((s) => ({
        ...s,
        access: s.access === 'checking' ? 'no' : s.access,
        rows: [],
        recordedUntil: null,
        status: 'error',
        error: message || FALLBACK,
      }))
    }

    const load = async () => {
      const check = await supabase.rpc('can_view_house_fees', { p_house_no: houseNo })
      if (cancelled) return
      if (check.error || check.data !== true) {
        setState({ access: 'no', rows: [], recordedUntil: null, status: 'ready', error: null })
        return
      }
      setState((s) => ({ ...s, access: 'yes' }))
      const [fees, until] = await Promise.all([
        supabase.rpc('household_fees', { p_house_no: houseNo }),
        supabase.rpc('fees_recorded_until'),
      ])
      if (cancelled) return
      if (fees.error) return fail(fees.error.message || FALLBACK)
      if (until.error) return fail(until.error.message || FALLBACK)
      setState({
        access: 'yes',
        rows: (fees.data as FeeRow[] | null) ?? [],
        recordedUntil: (until.data as string | null) ?? null,
        status: 'ready',
        error: null,
      })
    }
    load().catch((e: unknown) => fail(e instanceof Error ? e.message : FALLBACK))

    return () => { cancelled = true }
  }, [houseNo, attempt])

  const retry = useCallback(() => {
    setState((s) => ({ ...s, rows: [], recordedUntil: null, status: 'loading', error: null }))
    setAttempt((n) => n + 1)
  }, [])

  return { ...state, retry }
}

export type HouseholdFees = ReturnType<typeof useHouseholdFees>
