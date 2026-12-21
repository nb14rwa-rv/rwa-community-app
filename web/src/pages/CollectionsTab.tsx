import { fyLabel, formatDate } from '../lib/fees'
import { OVERDUE_TO, formatRupees, isStale, percent, yearsAfter } from '../lib/dashboard'
import type { YearCollection } from '../lib/dashboard'
import './dashboard.css'

type Props = {
  collections: YearCollection[]
  recordedUntil: string | null
  daysStale: number | null
}

export default function CollectionsTab({ collections, recordedUntil, daysStale }: Props) {
  const latestYear = collections.length ? Math.max(...collections.map((c) => c.year)) : null
  const stale = isStale(daysStale)
  const until = recordedUntil ? ` after ${formatDate(recordedUntil)}` : ''
  const later = yearsAfter(collections, OVERDUE_TO).map((y) => fyLabel(y))
  const laterNote = later.length
    ? `${later.join(' and ')} ${later.length === 1 ? 'looks' : 'look'} low because receipts${until} are not loaded yet. `
    : ''

  return (
    <>
      <section className="coll-card">
        <h2>Paid vs to pay by year</h2>
        {collections.length === 0
          ? <p className="muted">No fee records yet.</p>
          : (
            <>
              <ul className="year-rows">
                {collections.map((c) => {
                  const paidPct = percent(c.collected_rupees, c.billed_rupees)
                  const unpaidPct = c.billed_rupees > 0 ? 100 - paidPct : 0
                  const pending = stale && c.year === latestYear
                  return (
                    <li key={c.year} className="year-row">
                      <strong>{fyLabel(c.year)}</strong>
                      <div className="year-bar" aria-hidden="true">
                        <div className="year-paid" style={{ width: `${paidPct}%` }} />
                        <div className="year-unpaid" style={{ width: `${unpaidPct}%` }} />
                      </div>
                      <span className="year-text">
                        {pending
                          ? `${formatRupees(c.billed_rupees)} billed, entry pending`
                          : `${formatRupees(c.collected_rupees)} of ${formatRupees(c.billed_rupees)} (${paidPct}%)`}
                        {' · '}{c.paid} of {c.charged} paid
                      </span>
                    </li>
                  )
                })}
              </ul>
              <p className="muted">
                {laterNote}Green is paid, red is to pay.
              </p>
            </>
          )}
      </section>
    </>
  )
}
