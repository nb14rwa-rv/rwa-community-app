import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { deleteFundFile, openFundFile } from '../lib/fundFiles'
import { Icon } from '../components/Icon'
import { formatRupees } from '../lib/dashboard'
import { formatDate } from '../lib/fees'
import { LEDGER_FILTERS, carriedNote, categoryLabel, entryLines, filterCounts, filterLedger, filterTotal, hasNoBill, ledgerCsv, noBillSummary, type LedgerEntry, type LedgerFilter } from '../lib/funds'
import BudgetEditor from './BudgetEditor'
import { DepositFormView, ExpenseFormView, LinkFormView, ReimburseFormView } from './FundForms'
import './subscription.css'
import './funds.css'

type EventRow = { id: string; title: string; starts_on: string; funds_closed_on: string | null }
type Totals = {
  collected: number; spent: number; balance: number; open_reimbursements: number; open_reimbursement_amount: number
  cash_in_hand: number; closed: boolean; carried: number | null; cash_carried: number | null
}
type Category = { category: string; total: number }
type Doc = { id: string; title: string; doc_type: string; link_url: string | null; drive_file_id: string | null; expense_id: string | null; donation_batch_id: string | null }
type Panel = null | { kind: 'expense' } | { kind: 'deposit' } | { kind: 'link'; batch: string | null }
  | { kind: 'reimburse'; entry: LedgerEntry } | { kind: 'reverse' | 'unpay'; entry: LedgerEntry }

const GENERAL = 'general'

/** Admin Funds tab: every detail of an event's money. Totals, a filterable ledger of cards (donor and door, receipts, payees, who paid, reasons for reversals), documents beside their entry, closing. */
export default function EventFundsSection() {
  const [events, setEvents] = useState<EventRow[] | null>(null)
  const [pick, setPick] = useState<string>(GENERAL)
  const [totals, setTotals] = useState<Totals | null>(null)
  const [ledger, setLedger] = useState<LedgerEntry[]>([])
  const [cats, setCats] = useState<Category[]>([])
  const [docs, setDocs] = useState<Doc[]>([])
  const [panel, setPanel] = useState<Panel>(null)
  const [filter, setFilter] = useState<LedgerFilter>('all')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const eventId = pick === GENERAL ? null : pick

  useEffect(() => {
    let cancelled = false
    supabase.from('events').select('id,title,starts_on,funds_closed_on').order('starts_on', { ascending: false }).then(({ data }) => {
      if (cancelled) return
      const rows = (data as EventRow[] | null) ?? []
      setEvents(rows)
      const open = rows.find((r) => !r.funds_closed_on)
      if (open) setPick(open.id)
    })
    return () => { cancelled = true }
  }, [])

  const load = useCallback(async () => {
    const [t, l, c, d] = await Promise.all([
      supabase.rpc('event_fund_totals', { p_event_id: eventId }),
      supabase.rpc('event_ledger', { p_event_id: eventId }),
      supabase.rpc('event_expense_categories', { p_event_id: eventId }),
      eventId
        ? supabase.from('fund_documents').select('id,title,doc_type,link_url,drive_file_id,expense_id,donation_batch_id').eq('event_id', eventId).order('created_at', { ascending: false })
        : supabase.from('fund_documents').select('id,title,doc_type,link_url,drive_file_id,expense_id,donation_batch_id').is('event_id', null).order('created_at', { ascending: false }),
    ])
    const failed = t.error ?? l.error ?? c.error ?? d.error
    setError(failed ? failed.message : null)
    setTotals(((t.data as Totals[] | null) ?? [])[0] ?? null)
    setLedger((l.data as LedgerEntry[] | null) ?? [])
    setCats((c.data as Category[] | null) ?? [])
    setDocs((d.data as Doc[] | null) ?? [])
  }, [eventId])
  useEffect(() => { if (events) load() }, [events, load])

  const done = () => { setPanel(null); setReason(''); load(); refreshEvents() }
  function refreshEvents() {
    supabase.from('events').select('id,title,starts_on,funds_closed_on').order('starts_on', { ascending: false })
      .then(({ data }) => setEvents((data as EventRow[] | null) ?? []))
  }

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true); setError(null)
    const { error: err } = await fn()
    setBusy(false)
    if (err) { setError(err.message); return false }
    done()
    return true
  }

  async function reverse(entry: LedgerEntry) {
    if (!reason.trim()) { setError('Enter the reason for the reversal.'); return }
    if (panel?.kind === 'unpay' && entry.reimbursement_id) await run(() => supabase.rpc('reverse_reimbursement', { p_id: entry.reimbursement_id, p_reason: reason.trim() }))
    else if (entry.kind === 'expense') await run(() => supabase.rpc('reverse_expense', { p_batch_id: entry.entry_id, p_reason: reason.trim() }))
    else if (entry.kind === 'deposit') await run(() => supabase.rpc('reverse_cash_deposit', { p_id: entry.entry_id, p_reason: reason.trim() }))
  }

  const noBill = useMemo(() => noBillSummary(ledger), [ledger])
  const counts = useMemo(() => filterCounts(ledger), [ledger])
  const shown = useMemo(() => filterLedger(ledger, filter), [ledger, filter])
  const shownTotal = filterTotal(ledger, filter)
  const docsFor = (e: LedgerEntry) => docs.filter((d) => (e.kind === 'expense' && d.expense_id !== null && d.expense_id === e.expense_id) || (e.kind === 'donation' && d.donation_batch_id === e.entry_id))
  const looseDocs = docs.filter((d) => d.expense_id === null && d.donation_batch_id === null)
  const closed = totals?.closed ?? false
  const title = eventId ? events?.find((e) => e.id === eventId)?.title ?? 'Event' : 'General funds'

  function download() {
    const blob = new Blob([ledgerCsv(ledger)], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = `${title.replace(/[^A-Za-z0-9]+/g, '-')}-ledger.csv`; a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="fund-admin">
      {events === null && <p className="muted">Loading…</p>}
      {events !== null && (
        <>
          <label className="fund-pick">Event
            <select value={pick} onChange={(e) => { setPick(e.target.value); setPanel(null); setTotals(null); setFilter('all') }}>
              <option value={GENERAL}>General funds</option>
              {events.map((e) => <option key={e.id} value={e.id}>{e.title}{e.funds_closed_on ? ' (closed)' : ''}</option>)}
            </select>
          </label>

          {totals && (
            <div className="fund-summary">
              <dl className="fund-nums fund-tiles">
                <div><dt>Collected</dt><dd>{formatRupees(totals.collected)}</dd></div>
                <div><dt>Spent</dt><dd>{formatRupees(totals.spent)}</dd></div>
                <div className="fund-tile-main"><dt>Balance</dt><dd className={totals.balance < 0 ? 'neg' : undefined}>{formatRupees(totals.balance)}</dd></div>
                <div><dt>Cash in hand</dt><dd>{formatRupees(totals.cash_in_hand)}</dd></div>
                <div><dt>To pay back</dt><dd>{totals.open_reimbursements > 0 ? `${formatRupees(totals.open_reimbursement_amount)} (${totals.open_reimbursements})` : 'Nothing'}</dd></div>
                <div><dt>No bill</dt><dd>{noBill.count > 0 ? `${formatRupees(noBill.total)} (${noBill.count})` : 'None'}</dd></div>
              </dl>
              {closed && <p className="muted">{carriedNote(totals.carried)}{totals.cash_carried ? ` Cash of ${formatRupees(totals.cash_carried)} moved to general funds.` : ''}</p>}
              {cats.length > 0 && (
                <p className="muted fund-cats">{cats.map((c) => `${categoryLabel(c.category)} ${formatRupees(c.total)}`).join(' · ')}</p>
              )}
            </div>
          )}

          {eventId && events && <BudgetEditor key={eventId} eventId={eventId} closed={closed} others={events.filter((e) => e.id !== eventId).map((e) => ({ id: e.id, title: e.title }))} />}

          {!closed && panel === null && (
            <div className="row fund-actions">
              <button className="btn-icon press" onClick={() => setPanel({ kind: 'expense' })}><Icon name="receipt" size={18} />Add expense</button>
              <button className="secondary press" onClick={() => setPanel({ kind: 'deposit' })}>Cash deposit</button>
              <button className="secondary press" onClick={() => setPanel({ kind: 'link', batch: null })}>Add document</button>
            </div>
          )}
          {panel?.kind === 'expense' && <ExpenseFormView eventId={eventId} onDone={done} onCancel={() => setPanel(null)} />}
          {panel?.kind === 'deposit' && <DepositFormView eventId={eventId} onDone={done} onCancel={() => setPanel(null)} />}
          {panel?.kind === 'link' && <LinkFormView eventId={eventId} expenseBatchId={panel.batch} onDone={done} onCancel={() => setPanel(null)} />}
          {panel?.kind === 'reimburse' && panel.entry.expense_id && (
            <ReimburseFormView expenseId={panel.entry.expense_id} spentOn={panel.entry.entry_date} onDone={done} onCancel={() => setPanel(null)} />
          )}

          {ledger.length > 0 && (
            <>
              <div className="fund-chips" role="group" aria-label="Filter entries">
                {LEDGER_FILTERS.map((f) => (
                  <button key={f.id} className="fund-chip press" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                    {f.label} <span className="fund-chip-n">{counts[f.id]}</span>
                  </button>
                ))}
              </div>
              {shownTotal !== null && <p className="muted fund-filter-total">{counts[filter]} {counts[filter] === 1 ? 'entry' : 'entries'} · {formatRupees(shownTotal)}</p>}
            </>
          )}
          <ul className="fund-entries">
            {shown.map((e) => {
              const lines = entryLines(e)
              const inflow = e.kind === 'donation'
              const entryDocs = docsFor(e)
              return (
                <li key={`${e.kind}-${e.entry_id}`} className={`fund-entry ${inflow ? 'is-in' : 'is-out'}${e.reversed ? ' is-reversed' : ''}`}>
                  <div className="fund-entry-top">
                    <span className="fund-amt">{inflow ? '+' : e.kind === 'deposit' ? '' : '−'}{formatRupees(e.amount)}</span>
                    <span className="muted">{formatDate(e.entry_date)}</span>
                  </div>
                  <p className="fund-entry-title">{lines.title}</p>
                  {lines.meta.length > 0 && <p className="muted fund-entry-meta">{lines.meta.join(' · ')}</p>}
                  <p className="fund-tags">
                    <span className="tag">{inflow ? 'Money in' : e.kind === 'deposit' ? 'Banked' : 'Money out'}</span>
                    {e.reversed && <span className="tag">Reversed</span>}
                    {e.reimbursement === 'pending' && !e.reversed && <span className="tag">To pay back</span>}
                    {e.reimbursement === 'paid' && !e.reversed && <span className="tag">Paid back</span>}
                    {hasNoBill(e) && <span className="tag">No bill</span>}
                    {e.petty_cash && <span className="tag">Petty cash</span>}
                  </p>
                  {e.reversed && e.reversal_reason && <p className="muted fund-entry-meta">Reversed: {e.reversal_reason}</p>}
                  {entryDocs.map((d) => <DocLine key={d.id} d={d} closed={closed} busy={busy} setError={setError} run={run} />)}
                  {!e.reversed && !closed && e.kind !== 'donation' && (
                    <div className="row fund-entry-actions">
                      {e.kind === 'expense' && e.reimbursement === 'pending' && (
                        <button className="secondary press" onClick={() => setPanel({ kind: 'reimburse', entry: e })}>Pay back</button>
                      )}
                      {e.kind === 'expense' && <button className="secondary press" onClick={() => setPanel({ kind: 'link', batch: e.entry_id })}>Document</button>}
                      <button className="secondary press" onClick={() => { setPanel(panel?.kind === 'reverse' && panel.entry === e ? null : { kind: 'reverse', entry: e }); setReason('') }}>Reverse</button>
                    </div>
                  )}
                  {(panel?.kind === 'reverse' || panel?.kind === 'unpay') && panel.entry === e && (
                    <div className="row">
                      <input placeholder="Reason for reversal" value={reason} onChange={(ev) => setReason(ev.target.value)} aria-label="Reason for reversal" />
                      <button className="btn-icon press" disabled={busy} onClick={() => reverse(e)}>{busy ? 'Reversing…' : 'Confirm reversal'}</button>
                    </div>
                  )}
                  {e.kind === 'expense' && e.reimbursement === 'paid' && e.reimbursement_id && !closed && !e.reversed && (
                    <button className="link press" onClick={() => { setPanel(panel?.kind === 'unpay' && panel.entry === e ? null : { kind: 'unpay', entry: e }); setReason('') }}>Undo pay-back</button>
                  )}
                </li>
              )
            })}
          </ul>
          {ledger.length > 0 && shown.length === 0 && <p className="muted">Nothing in this filter.</p>}
          {ledger.length === 0 && !error && totals && <p className="muted">Nothing recorded here yet. Donations tagged to this event appear automatically.</p>}

          {looseDocs.length > 0 && (
            <>
              <h3 className="fund-h">Other documents</h3>
              <ul className="fund-entries">
                {looseDocs.map((d) => <li key={d.id} className="fund-entry"><DocLine d={d} closed={closed} busy={busy} setError={setError} run={run} /></li>)}
              </ul>
            </>
          )}

          <div className="row fund-actions">
            {ledger.length > 0 && <button className="secondary press" onClick={download}>Download CSV</button>}
            {ledger.length > 0 && <button className="secondary press" onClick={() => window.print()}>Print statement</button>}
            {eventId && !closed && (
              <button className="secondary press" disabled={busy} onClick={() => {
                if (window.confirm('Close this event? Its balance moves to general funds and nothing more can be recorded against it.')) {
                  run(() => supabase.rpc('close_event_funds', { p_event_id: eventId }))
                }
              }}>Close event funds</button>
            )}
            {eventId && closed && (
              <button className="secondary press" disabled={busy} onClick={() => run(() => supabase.rpc('reopen_event_funds', { p_event_id: eventId }))}>Reopen</button>
            )}
          </div>
          {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
        </>
      )}
    </div>
  )
}

type RunFn = (fn: () => PromiseLike<{ error: { message: string } | null }>) => Promise<boolean>

/** One attached document: its title and type, Open, and Remove while the event is open. */
function DocLine({ d, closed, busy, setError, run }: { d: Doc; closed: boolean; busy: boolean; setError: (m: string) => void; run: RunFn }) {
  return (
    <div className="fund-doc pay-line">
      <span><Icon name="receipt" size={16} /> {d.title} <small className="muted">{d.doc_type.replace('_', ' ')}</small></span>
      <span className="row">
        {d.link_url && <a className="link" href={d.link_url} target="_blank" rel="noopener noreferrer">Open</a>}
        {d.drive_file_id && (
          <button className="link press" onClick={async () => { const m = await openFundFile(d.id); if (m) setError(m) }}>Open</button>
        )}
        {d.link_url && !closed && (
          <button className="link press" disabled={busy} onClick={() => run(() => supabase.rpc('remove_fund_link', { p_id: d.id }))}>Remove</button>
        )}
        {d.drive_file_id && !closed && (
          <button className="link press" disabled={busy} onClick={() => {
            if (window.confirm('Remove this file? It is also deleted from Drive.')) {
              run(async () => { const m = await deleteFundFile(d.id); return { error: m ? { message: m } : null } })
            }
          }}>Remove</button>
        )}
      </span>
    </div>
  )
}
