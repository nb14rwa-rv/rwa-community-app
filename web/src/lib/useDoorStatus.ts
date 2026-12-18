import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { doorKey, type DoorInfo, type PayStatus } from './directoryFilter'

type State = { doors: Map<string, DoorInfo>; status: 'loading' | 'ready' | 'error' }
type Raw = { house_no: string; main_road: string | null; cross_road: string | null; sub_status: string }

const toStatus = (s: string): PayStatus => (s === 'paid' || s === 'unpaid' ? s : 'none')

/**
 * Every door's roads and subscription colour, kept in component state only. Residents get a colour and nothing else
 * from door_status(); admins read the same columns from household_cards().
 */
export function useDoorStatus(isAdmin: boolean): State & { retry: () => void } {
  const [state, setState] = useState<State>({ doors: new Map(), status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    supabase.rpc(isAdmin ? 'household_cards' : 'door_status').then(({ data, error }) => {
      if (cancelled) return
      if (error) { setState({ doors: new Map(), status: 'error' }); return }
      const doors = new Map<string, DoorInfo>()
      for (const r of (data as Raw[] | null) ?? []) {
        doors.set(doorKey(r.house_no), { house_no: r.house_no, main_road: r.main_road, cross_road: r.cross_road, sub_status: toStatus(r.sub_status) })
      }
      setState({ doors, status: 'ready' })
    }, () => { if (!cancelled) setState({ doors: new Map(), status: 'error' }) })
    return () => { cancelled = true }
  }, [isAdmin, attempt])

  const retry = useCallback(() => {
    setState({ doors: new Map(), status: 'loading' })
    setAttempt((n) => n + 1)
  }, [])
  return { ...state, retry }
}
