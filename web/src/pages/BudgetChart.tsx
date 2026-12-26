import { useState } from 'react'
import { Icon } from '../components/Icon'
import { formatRupees } from '../lib/dashboard'
import { categoryLabel } from '../lib/funds'
import { budgetTotal, categoryCompare, pctOf, plannedAmount, type BudgetLine, type Variable } from '../lib/budget'
import './funds.css'

/** How far along one amount is against its goal, in words and as a bar. Over the goal is said, not only coloured. */
function Meter({ label, part, whole, overIsBad }: { label: string; part: number; whole: number; overIsBad?: boolean }) {
  const pct = pctOf(part, whole)
  const over = overIsBad && part > whole
  return (
    <div className="meter">
      <div className="meter-top"><span>{label}</span><strong>{formatRupees(part)} <span className="muted">of {formatRupees(whole)}</span></strong></div>
      <div className="meter-track" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, pct)}>
        <span className={over ? 'cmp-over' : 'cmp-out'} style={{ width: `${Math.min(100, pct)}%` }} />
      </div>
      <small className={over ? 'meter-over' : 'muted'}>{over ? `Over by ${formatRupees(part - whole)}` : `${pct}%`}</small>
    </div>
  )
}

/** The budget as a picture: money raised against the target, spent against the plan, and planned vs spent per category. Tapping a category lists its lines. */
export default function BudgetChart({ lines, vars, actual, collected, target, closed, busy, onRemove }: {
  lines: BudgetLine[]; vars: Variable[]; actual: { category: string; total: number }[]; collected: number; target: number | null
  closed: boolean; busy: boolean; onRemove: (id: string) => void
}) {
  const [open, setOpen] = useState<string | null>(null)
  const total = budgetTotal(lines, vars)
  const spent = actual.reduce((s, a) => s + a.total, 0)
  const rows = categoryCompare(lines, vars, actual)
  const max = Math.max(1, ...rows.map((r) => Math.max(r.planned, r.actual)))

  return (
    <>
      {(target || total > 0) ? (
        <div className="card surface meters">
          {target ? <Meter label="Raised against target" part={collected} whole={target} /> : null}
          {total > 0 && <Meter label="Spent against budget" part={spent} whole={total} overIsBad />}
        </div>
      ) : null}

      {rows.length === 0 ? <p className="muted">Set a target or add a budget line, and the charts appear here.</p> : (
        <div className="card surface">
          <h3 className="fund-h">Planned and spent by category</h3>
          <ul className="demo-legend">
            <li><span className="demo-dot cmp-plan" aria-hidden="true" />Planned</li>
            <li><span className="demo-dot cmp-out" aria-hidden="true" />Spent</li>
          </ul>
          <ul className="cat-bars">
            {rows.map((r) => {
              const mine = lines.filter((l) => l.category === r.category)
              const isOpen = open === r.category
              const over = r.planned > 0 && r.actual > r.planned
              return (
                <li key={r.category}>
                  <button type="button" className="cat-bar press" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.category)}>
                    <span className="meter-top"><span>{categoryLabel(r.category)}</span><Icon name="chevron-right" size={16} /></span>
                    <span className="cat-line"><span>{formatRupees(r.planned)}</span><span className="cat-track"><span className="cmp-bar cmp-plan" style={{ width: `${pctOf(r.planned, max)}%` }} /></span></span>
                    <span className="cat-line"><span>{formatRupees(r.actual)}</span><span className="cat-track"><span className={`cmp-bar ${over ? 'cmp-over' : 'cmp-out'}`} style={{ width: `${pctOf(r.actual, max)}%` }} /></span></span>
                    {over && <small className="meter-over"><Icon name="triangle-alert" size={14} /> Over plan by {formatRupees(r.actual - r.planned)}</small>}
                  </button>
                  {isOpen && (
                    <ul className="cat-lines">
                      {mine.length === 0 && <li className="muted">Spent without a budget line.</li>}
                      {mine.map((l) => {
                        const v = vars.find((x) => x.id === l.qty_variable_id)
                        return (
                          <li key={l.id}>
                            <span className="meter-top"><span>{l.label}</span><strong>{formatRupees(plannedAmount(l, vars))}</strong></span>
                            <small className="muted">{v ? `${v.name} (${v.value})` : l.qty} × {formatRupees(l.unit_cost)}</small>
                            {!closed && <button type="button" className="link press cat-remove" disabled={busy} onClick={() => onRemove(l.id)}>Remove</button>}
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </>
  )
}
