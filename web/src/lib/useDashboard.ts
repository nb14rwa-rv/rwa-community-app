import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { OVERDUE_FROM, OVERDUE_TO } from './dashboard'
import type { Overview, YearCollection, OverdueDoor, Headline } from './dashboard'
import type { ReminderLast } from './reminders'

type State = {
  status: 'loading' | 'ready' | 'error'
  error: string | null
  overview: Overview | null
  headline: Headline | null
  collections: YearCollection[]
  overdue: OverdueDoor[]
  recordedUntil: string | null
  reminders: ReminderLast[]
}

const INITIAL: State = { status: 'loading', error: null, overview: null, headline: null, collections: [], overdue: [], recordedUntil: null, reminders: [] }
const FALLBACK = 'Could not load the dashboard.'

/** Loads the committee dashboard into component state only (never stored). An empty overview means no access. */
export function useDashboard() {
  const [state, setState] = useState<State>(INITIAL)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    const fail = (message: string) => {
      if (cancelled) return
      setState({ ...INITIAL, status: 'error', error: message || FALLBACK })
    }

    const load = async () => {
      const [overview, headline, collections, overdue, until, reminders] = await Promise.all([
        supabase.rpc('dashboard_overview'),
        supabase.rpc('dashboard_headline'),
        supabase.rpc('dashboard_collections'),
        supabase.rpc('dashboard_overdue_doors', { p_from_year: OVERDUE_FROM, p_to_year: OVERDUE_TO }),
        supabase.rpc('fees_recorded_until'),
        supabase.rpc('reminders_last'),
      ])
      if (cancelled) return
      const failed = overview.error ?? headline.error ?? collections.error ?? overdue.error ?? until.error
      if (failed) return fail(failed.message || FALLBACK)
      const rows = (overview.data as Overview[] | null) ?? []
      setState({
        status: 'ready',
        error: null,
        overview: rows[0] ?? null,
        headline: ((headline.data as Headline[] | null) ?? [])[0] ?? null,
        collections: (collections.data as YearCollection[] | null) ?? [],
        overdue: (overdue.data as OverdueDoor[] | null) ?? [],
        recordedUntil: (until.data as string | null) ?? null,
        // The reminder history is a nice-to-have: if it cannot load, the dashboard still works.
        reminders: reminders.error ? [] : ((reminders.data as ReminderLast[] | null) ?? []),
      })
    }
    load().catch((e: unknown) => fail(e instanceof Error ? e.message : FALLBACK))

    return () => { cancelled = true }
  }, [attempt])

  const retry = useCallback(() => {
    setState(INITIAL)
    setAttempt((n) => n + 1)
  }, [])

  return { ...state, retry }
}

export type DashboardData = ReturnType<typeof useDashboard>
