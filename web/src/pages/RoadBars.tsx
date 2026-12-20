import { formatRupees } from '../lib/dashboard'
import { percentPaid, roadSummary } from '../lib/roads'
import type { RoadRow } from '../lib/roads'
import './dashboard.css'

/** One bar per road: paid doors in green, unpaid in red. Each bar is a button that opens that road's doors. */
export default function RoadBars({ title, rows, picked, onPick }: {
  title: string
  rows: RoadRow[]
  picked: string | null
  onPick: (row: RoadRow) => void
}) {
  if (rows.length === 0) return null
  return (
    <section className="road-card">
      <h3>{title}</h3>
      <ul className="road-rows">
        {rows.map((r) => {
          const key = `${r.road_kind}:${r.road}`
          const paid = percentPaid(r)
          return (
            <li key={key}>
              <button
                type="button"
                className={`road-row${picked === key ? ' picked' : ''}`}
                aria-label={roadSummary(r)}
                aria-pressed={picked === key}
                onClick={() => onPick(r)}
              >
                <span className="road-name">{r.road}</span>
                <span className="year-bar" aria-hidden="true">
                  <span className="year-paid" style={{ width: `${paid}%` }} />
                  <span className="year-unpaid" style={{ width: `${r.doors > 0 ? 100 - paid : 0}%` }} />
                </span>
                <span className="road-text" aria-hidden="true">
                  {r.doors_paid}/{r.doors} paid · {formatRupees(r.due)} due
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
