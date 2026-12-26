import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { formatRupees } from '../lib/dashboard'
import { categoryLabel } from '../lib/funds'
import { categoryCompare, pctOf, type BudgetLine, type Variable } from '../lib/budget'
import EventFundCards, { type FundOverview } from './EventFundCards'
import DonorsPanel from './DonorsPanel'

type Cat = { category: string; total: number }
type BudgetRow = { line_id: string; category: string; label: string; qty: number; qty_variable_id: string | null; unit_cost: number; planned: number }

/** Dashboard Donations section (admins): per-event cards, planned vs actual by category, events compared, donors. Renders nothing for a non-admin or when there is nothing yet. */
export default function DonationsOverview() {
  const [rows, setRows] = useState<FundOverview[] | null>(null)
  const [pick, setPick] = useState<string>('')
  useEffect(() => {
    let cancelled = false
    supabase.rpc('event_fund_overview').then(({ data }) => {
      if (cancelled) return
      const r = ((data as FundOverview[] | null) ?? [])
      setRows(r)
      const first = r.find((x) => x.event_id !== null && !x.closed) ?? r.find((x) => x.event_id !== null) ?? r[0]
      if (first) setPick(first.event_id ?? 'general')
    })
    return () => { cancelled = true }
  }, [])

  const selected = rows?.find((r) => (r.event_id ?? 'general') === pick) ?? null
  if (!rows || rows.length === 0 || !selected) return null
  const eventId = selected.event_id
  const maxMoney = Math.max(1, ...rows.map((r) => Math.max(r.collected, r.spent)))

  return (
    <section className="donations-section" aria-label="Donations">
      <h2>Donations and events</h2>
      <div className="fund-chips" role="group" aria-label="Event">
        {rows.map((r) => (
          <button key={r.event_id ?? 'general'} className="fund-chip press" aria-pressed={(r.event_id ?? 'general') === pick} onClick={() => setPick(r.event_id ?? 'general')}>{r.title}</button>
        ))}
      </div>
      <EventFundCards row={selected} />
      {eventId && <CategoryChart eventId={eventId} />}

      {rows.length > 1 && (
        <div className="card surface">
          <h3 className="demo-sub">Events compared</h3>
          <ul className="cmp-rows">
            {rows.map((r) => (
              <li key={r.event_id ?? 'general'} className="cmp-row" title={`${r.title}: collected ${formatRupees(r.collected)}, spent ${formatRupees(r.spent)}`}>
                <span className="cmp-name">{r.title}</span>
                <span className="cmp-bars">
                  <span className="cmp-bar cmp-in" style={{ width: `${pctOf(r.collected, maxMoney)}%` }} />
                  <span className="cmp-bar cmp-out" style={{ width: `${pctOf(r.spent, maxMoney)}%` }} />
                </span>
                <span className="cmp-n">{formatRupees(r.collected)} / {formatRupees(r.spent)}</span>
              </li>
            ))}
          </ul>
          <ul className="demo-legend">
            <li><span className="demo-dot cmp-in" aria-hidden="true" />Collected</li>
            <li><span className="demo-dot cmp-out" aria-hidden="true" />Spent</li>
          </ul>
        </div>
      )}

      <DonorsPanel key={eventId ?? 'fy'} eventId={eventId} />
    </section>
  )
}

function CategoryChart({ eventId }: { eventId: string }) {
  const [data, setData] = useState<{ lines: BudgetLine[]; vars: Variable[]; actual: Cat[] } | null>(null)
  useEffect(() => {
    let cancelled = false
    Promise.all([
      supabase.rpc('event_budget', { p_event_id: eventId }),
      supabase.rpc('event_expense_categories', { p_event_id: eventId }),
    ]).then(([b, c]) => {
      if (cancelled) return
      const lines = ((b.data as BudgetRow[] | null) ?? []).map((r) => ({ id: r.line_id, category: r.category, label: r.label, qty: 1, qty_variable_id: null, unit_cost: r.planned }))
      setData({ lines, vars: [], actual: (c.data as Cat[] | null) ?? [] })
    })
    return () => { cancelled = true }
  }, [eventId])
  const cmp = useMemo(() => (data ? categoryCompare(data.lines, data.vars, data.actual) : []), [data])
  if (cmp.length === 0) return null
  const max = Math.max(1, ...cmp.map((c) => Math.max(c.planned, c.actual)))
  return (
    <div className="card surface">
      <h3 className="demo-sub">Planned vs actual</h3>
      <ul className="cmp-rows">
        {cmp.map((c) => (
          <li key={c.category} className="cmp-row" title={`${categoryLabel(c.category)}: planned ${formatRupees(c.planned)}, spent ${formatRupees(c.actual)}`}>
            <span className="cmp-name">{categoryLabel(c.category)}</span>
            <span className="cmp-bars">
              <span className="cmp-bar cmp-plan" style={{ width: `${pctOf(c.planned, max)}%` }} />
              <span className={`cmp-bar ${c.planned > 0 && c.actual > c.planned ? 'cmp-over' : 'cmp-out'}`} style={{ width: `${pctOf(c.actual, max)}%` }} />
            </span>
            <span className="cmp-n">{formatRupees(c.planned)} / {formatRupees(c.actual)}</span>
          </li>
        ))}
      </ul>
      <ul className="demo-legend">
        <li><span className="demo-dot cmp-plan" aria-hidden="true" />Planned</li>
        <li><span className="demo-dot cmp-out" aria-hidden="true" />Spent</li>
        <li><span className="demo-dot cmp-over" aria-hidden="true" />Over plan</li>
      </ul>
      <details className="demo-details">
        <summary>Show as table</summary>
        <table className="demo-table">
          <thead><tr><th scope="col">Category</th><th scope="col">Planned</th><th scope="col">Spent</th></tr></thead>
          <tbody>{cmp.map((c) => <tr key={c.category}><th scope="row">{categoryLabel(c.category)}</th><td>{formatRupees(c.planned)}</td><td>{formatRupees(c.actual)}</td></tr>)}</tbody>
        </table>
      </details>
    </div>
  )
}
