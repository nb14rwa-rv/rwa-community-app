import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { fyLabel } from '../lib/fees'
import { formatRupees } from '../lib/dashboard'
import { groupRoads } from '../lib/roads'
import type { RoadDoor, RoadRow } from '../lib/roads'
import RoadBars from './RoadBars'
import './dashboard.css'

const FALLBACK = 'Could not load the roads.'

/** Admin-only: this year's (or a chosen year's) subscription by main and cross road. Counts and rupees only, never names. */
export default function RoadsCard({ years }: { years: number[] }) {
  const [year, setYear] = useState<number | null>(null)
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error'; rows: RoadRow[]; error: string | null }>({ status: 'loading', rows: [], error: null })
  const [attempt, setAttempt] = useState(0)
  const [picked, setPicked] = useState<RoadRow | null>(null)
  const [doors, setDoors] = useState<{ status: 'loading' | 'ready' | 'error'; rows: RoadDoor[] }>({ status: 'ready', rows: [] })

  useEffect(() => {
    let cancelled = false
    supabase.rpc('road_subscription', { p_year: year }).then(({ data, error }) => {
      if (cancelled) return
      if (error) setState({ status: 'error', rows: [], error: error.message || FALLBACK })
      else setState({ status: 'ready', rows: (data ?? []) as RoadRow[], error: null })
    })
    return () => { cancelled = true }
  }, [year, attempt])

  useEffect(() => {
    if (!picked) return
    let cancelled = false
    supabase.rpc('road_doors', { p_kind: picked.road_kind, p_road: picked.road, p_year: year }).then(({ data, error }) => {
      if (cancelled) return
      if (error) setDoors({ status: 'error', rows: [] })
      else setDoors({ status: 'ready', rows: (data ?? []) as RoadDoor[] })
    })
    return () => { cancelled = true }
  }, [picked, year])

  const changeYear = (v: string) => {
    setState({ status: 'loading', rows: [], error: null })
    setPicked(null)
    setYear(v === '' ? null : Number(v))
  }
  const pick = (row: RoadRow) => {
    // Tapping the open road again must not reset the door list: the doors effect only re-runs when the road changes.
    if (picked && picked.road_kind === row.road_kind && picked.road === row.road) return
    setDoors({ status: 'loading', rows: [] })
    setPicked(row)
  }

  const groups = groupRoads(state.rows)
  const pickedKey = picked ? `${picked.road_kind}:${picked.road}` : null
  const unpaidDoors = doors.rows.filter((d) => !d.paid)

  return (
    <section className="coll-card" aria-labelledby="roads-h">
      <h2 id="roads-h">Subscription by road</h2>
      <label className="road-year">
        Year{' '}
        <select value={year ?? ''} onChange={(e) => changeYear(e.target.value)}>
          <option value="">This year</option>
          {[...years].sort((a, b) => b - a).map((y) => <option key={y} value={y}>{fyLabel(y)}</option>)}
        </select>
      </label>

      {state.status === 'loading' && <p className="muted" role="status">Loading roads…</p>}
      {state.status === 'error' && (
        <div role="alert">
          <p className="error">{state.error}</p>
          <button onClick={() => { setState({ status: 'loading', rows: [], error: null }); setAttempt((n) => n + 1) }}>Retry</button>
        </div>
      )}
      {state.status === 'ready' && state.rows.length === 0 && <p className="muted">No subscription charges for this year.</p>}

      {state.status === 'ready' && state.rows.length > 0 && (
        <>
          <RoadBars title="Main roads" rows={groups.main} picked={pickedKey} onPick={pick} />
          <RoadBars title="Cross roads" rows={groups.cross} picked={pickedKey} onPick={pick} />
          {groups.none && <RoadBars title="Not on a road yet" rows={[groups.none]} picked={pickedKey} onPick={pick} />}
          <p className="muted">A door on both a main and a cross road is counted in both. Vacant sites are not counted.</p>
        </>
      )}

      {picked && (
        <div className="road-doors" aria-live="polite">
          <h3>{picked.road}: {picked.doors_unpaid} to chase</h3>
          {doors.status === 'loading' && <p className="muted">Loading doors…</p>}
          {doors.status === 'error' && <p className="error">Could not load the doors.</p>}
          {doors.status === 'ready' && (
            <ul className="door-tiles">
              {[...unpaidDoors, ...doors.rows.filter((d) => d.paid)].map((d) => (
                <li key={d.house_no}>
                  <Link
                    className={`door-tile ${d.paid ? 'tile-paid' : 'tile-unpaid'}`}
                    to={`/door?no=${encodeURIComponent(d.house_no)}&tab=subscription`}
                    aria-label={`Door ${d.house_no}, ${d.paid ? 'paid' : `${formatRupees(d.due)} due`}, open subscription`}
                  >
                    <strong className="house-no" data-long={d.house_no.length > 5 ? '' : undefined}>{d.house_no}</strong>
                    <small>{d.paid ? 'Paid' : `${formatRupees(d.due)} due`}</small>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
