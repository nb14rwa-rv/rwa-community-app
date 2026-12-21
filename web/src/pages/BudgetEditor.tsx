import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { formatRupees } from '../lib/dashboard'
import { EXPENSE_CATEGORIES, categoryLabel } from '../lib/funds'
import { budgetTotal, plannedAmount, type BudgetLine, type Variable } from '../lib/budget'
import './funds.css'

type EventOpt = { id: string; title: string }
type Rpc = PromiseLike<{ data: unknown; error: { message: string } | null }>
const call = (fn: string, args: Record<string, unknown>) => supabase.rpc(fn, args) as unknown as Rpc

/** Admin-only budget for one event: a fundraising target, named variables and budget lines (quantity x unit cost). Read-only once the event's funds are closed. */
export default function BudgetEditor({ eventId, closed, others }: { eventId: string; closed: boolean; others: EventOpt[] }) {
  const [vars, setVars] = useState<Variable[]>([])
  const [lines, setLines] = useState<BudgetLine[]>([])
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [vName, setVName] = useState('')
  const [vValue, setVValue] = useState('')
  const [nl, setNl] = useState({ category: 'food', label: '', qty: '1', variable: '', unit: '' })
  const [copyFrom, setCopyFrom] = useState('')

  const load = useCallback(async () => {
    const [v, l, t] = await Promise.all([
      supabase.rpc('event_variables_list', { p_event_id: eventId }),
      supabase.rpc('event_budget', { p_event_id: eventId }),
      supabase.from('events').select('fund_target').eq('id', eventId).single(),
    ])
    setVars(((v.data as { id: string; name: string; value: number }[] | null) ?? []).map((r) => ({ id: r.id, name: r.name, value: Number(r.value) })))
    setLines(((l.data as { line_id: string; category: string; label: string; qty: number; qty_variable_id: string | null; unit_cost: number }[] | null) ?? [])
      .map((r) => ({ id: r.line_id, category: r.category, label: r.label, qty: Number(r.qty), qty_variable_id: r.qty_variable_id, unit_cost: r.unit_cost })))
    const ft = (t.data as { fund_target: number | null } | null)?.fund_target
    setTarget(ft === null || ft === undefined ? '' : String(ft))
  }, [eventId])
  useEffect(() => { void load() }, [load])

  async function run(p: Rpc, after?: () => void) {
    setBusy(true); setError(null)
    const { error: err } = await p
    setBusy(false)
    if (err) { setError(err.message); return }
    after?.()
    await load()
  }

  const total = budgetTotal(lines, vars)
  const num = (s: string) => (s.trim() === '' ? NaN : Number(s))

  return (
    <section className="fund-budget" aria-label="Budget">
      <h3 className="fund-h">Budget</h3>
      {error && <p className="error" role="alert">{error}</p>}

      <label className="fund-pick">Fundraising target (Rs)
        <span className="row">
          <input inputMode="numeric" value={target} disabled={closed} onChange={(e) => setTarget(e.target.value)} placeholder="No target" />
          {!closed && <button className="secondary press" disabled={busy || (target.trim() !== '' && !(num(target) >= 0))}
            onClick={() => run(call('set_fund_target', { p_event_id: eventId, p_target: target.trim() === '' ? null : Math.round(num(target)) }))}>Save</button>}
        </span>
      </label>

      <h4 className="fund-sub">Variables</h4>
      {vars.length === 0 && <p className="muted">None. Add one, such as Attendees, to reuse it in several lines.</p>}
      <ul className="fund-entries">
        {vars.map((v) => (
          <li key={v.id} className="fund-entry">
            <span className="row">
              <strong>{v.name}</strong>
              {closed ? <span>{v.value}</span> : (
                <input aria-label={`${v.name} value`} inputMode="decimal" defaultValue={v.value} key={`${v.id}-${v.value}`} style={{ maxWidth: 110 }}
                  onBlur={(e) => { const n = num(e.target.value); if (n >= 0 && n !== v.value) void run(call('save_event_variable', { p_event_id: eventId, p_id: v.id, p_name: v.name, p_value: n })) }} />
              )}
              {!closed && <button className="link press" disabled={busy} onClick={() => run(call('delete_event_variable', { p_id: v.id }))}>Remove</button>}
            </span>
          </li>
        ))}
      </ul>
      {!closed && (
        <div className="row">
          <input placeholder="Name" aria-label="Variable name" value={vName} onChange={(e) => setVName(e.target.value)} />
          <input placeholder="Value" aria-label="Variable value" inputMode="decimal" value={vValue} onChange={(e) => setVValue(e.target.value)} style={{ maxWidth: 110 }} />
          <button className="secondary press" disabled={busy || !vName.trim() || !(num(vValue) >= 0)}
            onClick={() => run(call('save_event_variable', { p_event_id: eventId, p_id: null, p_name: vName, p_value: num(vValue) }), () => { setVName(''); setVValue('') })}>Add</button>
        </div>
      )}

      <h4 className="fund-sub">Lines</h4>
      {lines.length === 0 && <p className="muted">No budget lines yet.</p>}
      <ul className="fund-entries">
        {lines.map((l) => {
          const v = vars.find((x) => x.id === l.qty_variable_id)
          return (
            <li key={l.id} className="fund-entry">
              <div className="fund-entry-top">
                <span className="fund-entry-title">{l.label}</span>
                <span className="fund-amt">{formatRupees(plannedAmount(l, vars))}</span>
              </div>
              <p className="muted fund-entry-meta">{categoryLabel(l.category)} · {v ? `${v.name} (${v.value})` : l.qty} × {formatRupees(l.unit_cost)}</p>
              {!closed && <button className="link press" disabled={busy} onClick={() => run(call('delete_budget_line', { p_id: l.id }))}>Remove</button>}
            </li>
          )
        })}
      </ul>
      {!closed && (
        <div className="fund-form">
          <select aria-label="Category" value={nl.category} onChange={(e) => setNl({ ...nl, category: e.target.value })}>
            {EXPENSE_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          <input placeholder="What is it for" aria-label="Line label" value={nl.label} onChange={(e) => setNl({ ...nl, label: e.target.value })} />
          <div className="row">
            <select aria-label="Quantity from" value={nl.variable} onChange={(e) => setNl({ ...nl, variable: e.target.value })}>
              <option value="">Fixed quantity</option>
              {vars.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
            {nl.variable === '' && <input aria-label="Quantity" inputMode="decimal" value={nl.qty} onChange={(e) => setNl({ ...nl, qty: e.target.value })} style={{ maxWidth: 90 }} />}
            <input aria-label="Unit cost" placeholder="Unit cost" inputMode="numeric" value={nl.unit} onChange={(e) => setNl({ ...nl, unit: e.target.value })} style={{ maxWidth: 120 }} />
          </div>
          <button className="btn-icon press" disabled={busy || !nl.label.trim() || !(num(nl.unit) >= 0) || (nl.variable === '' && !(num(nl.qty) >= 0))}
            onClick={() => run(call('save_budget_line', {
              p_event_id: eventId, p_id: null, p_category: nl.category, p_label: nl.label,
              p_qty: nl.variable === '' ? num(nl.qty) : null, p_qty_variable_id: nl.variable || null, p_unit_cost: Math.round(num(nl.unit)), p_note: null,
            }), () => setNl({ category: nl.category, label: '', qty: '1', variable: '', unit: '' }))}>Add line</button>
        </div>
      )}
      <p><strong>Total planned: {formatRupees(total)}</strong></p>

      {!closed && others.length > 0 && (
        <div className="row">
          <select aria-label="Copy budget from" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
            <option value="">Copy budget from…</option>
            {others.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
          </select>
          <button className="secondary press" disabled={busy || !copyFrom}
            onClick={() => {
              const has = lines.length > 0 || vars.length > 0
              if (has && !window.confirm('This replaces the budget of this event. Continue?')) return
              void run(call('copy_event_budget', { p_from: copyFrom, p_to: eventId, p_replace: has }), () => setCopyFrom(''))
            }}>Copy</button>
        </div>
      )}
    </section>
  )
}
