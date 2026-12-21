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
  const parts = [
    { k: 'F', label: 'Women', n: s.byGender.F, cls: 'f' },
    { k: 'M', label: 'Men', n: s.byGender.M, cls: 'm' },
    { k: 'O', label: 'Other', n: s.byGender.O, cls: 'o' },
    { k: 'unknown', label: 'Not stated', n: s.byGender.unknown, cls: 'u' },
  ].filter((x) => x.n > 0)
  const rows = BANDS.filter((b) => s.byBand[b.v].total > 0)
  const maxHalf = Math.max(1, ...rows.map((b) => Math.max(s.byBand[b.v].F, s.byBand[b.v].M)))
  const pct = (n: number) => `${Math.round((n / s.total) * 100)}%`
  return (
    <section className="card surface">
      <h2>People by gender and age</h2>
      <p><strong>{s.total}</strong> people on the roll.</p>

      <div className="demo-split" role="img" aria-label={parts.map((x) => `${x.label} ${x.n}`).join(', ')}>
        {parts.map((x) => (
          <span key={x.k} className={`demo-seg demo-${x.cls}`} style={{ flexGrow: x.n }} title={`${x.label}: ${x.n} (${pct(x.n)})`} />
        ))}
      </div>
      <ul className="demo-legend">
        {parts.map((x) => (
          <li key={x.k}><span className={`demo-dot demo-${x.cls}`} aria-hidden="true" />{x.label} <strong>{x.n}</strong> <span className="muted">{pct(x.n)}</span></li>
        ))}
      </ul>

      <h3 className="demo-sub">Age pyramid</h3>
      <div className="demo-pyr" role="list">
        <div className="demo-pyr-head" aria-hidden="true"><span>Women</span><span /><span>Men</span></div>
        {rows.map((b) => {
          const c = s.byBand[b.v]
          return (
            <div key={b.v} className="demo-pyr-row" role="listitem" title={`${b.label}: ${c.F} women, ${c.M} men${c.O + c.unknown > 0 ? `, ${c.O + c.unknown} other or not stated` : ''}`}>
              <span className="demo-pyr-side">
                <span className="demo-pyr-n">{c.F}</span>
                <span className="demo-track demo-track-left"><span className="demo-bar demo-f" style={{ width: `${(c.F / maxHalf) * 100}%` }} /></span>
              </span>
              <span className="demo-pyr-label">{b.label}</span>
              <span className="demo-pyr-side">
                <span className="demo-track"><span className="demo-bar demo-m" style={{ width: `${(c.M / maxHalf) * 100}%` }} /></span>
                <span className="demo-pyr-n">{c.M}</span>
              </span>
            </div>
          )
        })}
      </div>
      <p className="muted">Bars count women and men; people of other or unstated gender are in the table below. Unknown age means no date of birth is recorded; many are estimated from the voter roll.</p>

      <details className="demo-details">
        <summary>Show as table</summary>
        <table className="demo-table">
          <thead>
            <tr><th scope="col">Age</th><th scope="col">Women</th><th scope="col">Men</th><th scope="col">Other</th><th scope="col">Not stated</th><th scope="col">Total</th></tr>
          </thead>
          <tbody>
            {rows.map((b) => {
              const c = s.byBand[b.v]
              return <tr key={b.v}><th scope="row">{b.label}</th><td>{c.F}</td><td>{c.M}</td><td>{c.O}</td><td>{c.unknown}</td><td>{c.total}</td></tr>
            })}
          </tbody>
        </table>
      </details>
    </section>
  )
}
