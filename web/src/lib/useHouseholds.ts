import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { Card } from './households'

type State = { cards: Card[]; status: 'loading' | 'ready' | 'error'; error: string | null }

/** Loads the household list once per mount into component state only (never stored). */
export function useHouseholds(): State & { retry: () => void } {
  const [state, setState] = useState<State>({ cards: [], status: 'loading', error: null })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    supabase.rpc('household_cards').then(({ data, error }) => {
      if (cancelled) return
      if (error) setState({ cards: [], status: 'error', error: error.message })
      else setState({ cards: (data as Card[] | null) ?? [], status: 'ready', error: null })
    }, (e: unknown) => {
      if (cancelled) return
      setState({ cards: [], status: 'error', error: e instanceof Error ? e.message : 'Could not load the list.' })
    })
    return () => { cancelled = true }
  }, [attempt])

  const retry = useCallback(() => {
    setState({ cards: [], status: 'loading', error: null })
    setAttempt((n) => n + 1)
  }, [])

  return { ...state, retry }
}
