import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { Member } from './households'

type State = { members: Member[]; status: 'loading' | 'ready' | 'error'; error: string | null }

/** Loads one household's members into component state only (never stored). Mount it keyed by door so a new door starts fresh. */
export function useHouseholdDetail(houseNo: string): State & { retry: () => void } {
  const [state, setState] = useState<State>({ members: [], status: 'loading', error: null })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    supabase.rpc('household_detail', { p_house_no: houseNo }).then(({ data, error }) => {
      if (cancelled) return
      if (error) setState({ members: [], status: 'error', error: error.message })
      else setState({ members: (data as Member[] | null) ?? [], status: 'ready', error: null })
    }, (e: unknown) => {
      if (cancelled) return
      setState({ members: [], status: 'error', error: e instanceof Error ? e.message : 'Could not load the details.' })
    })
    return () => { cancelled = true }
  }, [houseNo, attempt])

  const retry = useCallback(() => {
    setState({ members: [], status: 'loading', error: null })
    setAttempt((n) => n + 1)
  }, [])

  return { ...state, retry }
}
