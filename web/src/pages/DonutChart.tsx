import { donutSlices } from '../lib/dashboard'
import './dashboard.css'

export type DonutSlice = { label: string; value: number; tone: 'good' | 'accent' | 'muted' | 'bad' }

export default function DonutChart({ title, slices }: { title: string; slices: DonutSlice[] }) {
  const clean = slices.map((s) => ({ ...s, value: Number.isFinite(s.value) && s.value > 0 ? s.value : 0 }))
  const total = clean.reduce((a, s) => a + s.value, 0)
  const arcs = donutSlices(clean.map((s) => s.value))
  const summary = clean.map((s) => `${s.label} ${s.value}`).join(', ')

  return (
    <section className="donut-card">
      <h2>{title}</h2>
      {total === 0
        ? <p className="muted">No data yet</p>
        : (
          <div className="donut-wrap">
            <svg className="donut" viewBox="0 0 42 42" role="img" aria-label={`${title}: ${summary}`}>
              <circle className="donut-track" cx="21" cy="21" r="15.9155" />
              {clean.map((s, i) => s.value > 0 && (
                <circle
                  key={s.label}
                  className={`donut-slice tone-${s.tone}`}
                  cx="21" cy="21" r="15.9155"
                  pathLength={100}
                  strokeDasharray={`${arcs[i].length * 100} ${100 - arcs[i].length * 100}`}
                  strokeDashoffset={-arcs[i].start * 100}
                  transform="rotate(-90 21 21)"
                />
              ))}
              <text className="donut-total" x="21" y="21" textAnchor="middle" dominantBaseline="central">{total}</text>
            </svg>
            <ul className="legend">
              {clean.map((s) => (
                <li key={s.label}><span className={`swatch tone-${s.tone}`} aria-hidden="true" />{s.label}: <strong>{s.value}</strong></li>
              ))}
            </ul>
          </div>
        )}
    </section>
  )
}
