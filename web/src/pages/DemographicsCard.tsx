import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { BANDS, summarize, type DemoRow, type Summary } from '../lib/demographics'

/** Dashboard card: people by gender and age band. Counts only. Renders nothing on error or when there is no data (not an admin). */
export default function DemographicsCard() {
  const [s, setS] = useState<Summary | null>(null)
  useEffect(() => {
    let cancelled = false
    supabase.rpc('admin_demographics').then(({ data }) => {
      const rows = (data as DemoRow[] | null) ?? []
      if (!cancelled && rows.length > 0) setS(summarize(rows))
    })
    return () => { cancelled = true }
  }, [])

  if (!s) return null
  return (
    <section className="card surface">
      <h2>People by gender and age</h2>
      <p>
        <strong>{s.total}</strong> people: {s.byGender.F} women, {s.byGender.M} men
        {s.byGender.O > 0 ? `, ${s.byGender.O} other` : ''}{s.byGender.unknown > 0 ? `, ${s.byGender.unknown} not stated` : ''}.
      </p>
      <table className="demo-table">
        <thead>
          <tr><th scope="col">Age</th><th scope="col">Women</th><th scope="col">Men</th><th scope="col">Other</th><th scope="col">Not stated</th><th scope="col">Total</th></tr>
        </thead>
        <tbody>
          {BANDS.filter((b) => s.byBand[b.v].total > 0).map((b) => {
            const c = s.byBand[b.v]
            return <tr key={b.v}><th scope="row">{b.label}</th><td>{c.F}</td><td>{c.M}</td><td>{c.O}</td><td>{c.unknown}</td><td>{c.total}</td></tr>
          })}
        </tbody>
      </table>
      <p className="muted">Unknown age means no date of birth is recorded; many are estimated from the voter roll.</p>
    </section>
  )
}
