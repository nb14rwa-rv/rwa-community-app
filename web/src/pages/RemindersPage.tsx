import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import { CopyReminder, SendReminder } from '../components/SendReminder'
import StateMessage from '../components/StateMessage'
import ReminderFilterSheet from './ReminderFilterSheet'
import { OVERDUE_FROM, OVERDUE_TO, formatRupees, isStale, reminderForDoor, reminderForGroup, yearsSummary } from '../lib/dashboard'
import { formatDate, fyLabel } from '../lib/fees'
import { EMPTY_REMINDER_FILTERS, activeReminderGroups, applyReminderFilters, daysSince, type ReminderFilters, type WorkRow } from '../lib/reminders'
import './dashboard.css'
import './funds.css'

type LogRow = { id: string; kind: 'door' | 'group'; house_no: string | null; head_name: string | null; sent_at: string; sent_by_name: string | null; paid_since_rupees: number }
type Fresh = { days_stale: number | null; last_payment_on: string | null }

const stamp = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

/** Admin: who to chase (overdue doors with filters and reminder history) and the log of reminders opened in WhatsApp. */
export default function RemindersPage() {
  const [rows, setRows] = useState<WorkRow[] | null>(null)
  const [log, setLog] = useState<LogRow[]>([])
  const [fresh, setFresh] = useState<Fresh | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<'chase' | 'log'>('chase')
  const [filters, setFilters] = useState<ReminderFilters>(EMPTY_REMINDER_FILTERS)
  const [sheet, setSheet] = useState(false)

  const load = useCallback(async () => {
    const [w, l, h] = await Promise.all([
      supabase.rpc('reminder_worklist', { p_from_year: OVERDUE_FROM, p_to_year: OVERDUE_TO }),
      supabase.rpc('reminder_log_entries', { p_limit: 300 }),
      supabase.rpc('dashboard_headline'),
    ])
    if (w.error) { setError(w.error.message); setRows([]); return }
    setError(null)
    setRows((w.data as WorkRow[] | null) ?? [])
    setLog(l.error ? [] : ((l.data as LogRow[] | null) ?? []))
    const head = ((h.data as Fresh[] | null) ?? [])[0]
    setFresh(head ?? null)
  }, [])
  useEffect(() => { void load() }, [load])

  const stale = fresh ? isStale(fresh.days_stale) : true
  const roads = useMemo(() => [...new Set((rows ?? []).flatMap((r) => [r.main_road, r.cross_road]).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), [rows])
  const shown = useMemo(() => applyReminderFilters(rows ?? [], filters), [rows, filters])
  const nActive = activeReminderGroups(filters)
  const groupText = reminderForGroup({ fromYear: OVERDUE_FROM, toYear: OVERDUE_TO, recordedUntil: fresh?.last_payment_on ?? null })
  const reason = stale ? 'Payments are not up to date, so reminders are paused.' : null
  const lastGroup = log.find((x) => x.kind === 'group')?.sent_at ?? null

  return (
    <div className="dashboard reminders-page">
      <h1><Icon name="message-circle" size={24} /> Reminders</h1>
      <p className={stale ? 'stale-note' : 'muted'}>
        {fresh?.last_payment_on ? `Payments recorded up to ${formatDate(fresh.last_payment_on)}` : 'No payments recorded yet'}
        {stale ? '. Reminders are paused until payments are entered.' : ''}
      </p>
      <div className="fund-chips" role="group" aria-label="View">
        <button className="fund-chip press" aria-pressed={tab === 'chase'} onClick={() => setTab('chase')}>To chase{rows ? ` ${rows.length}` : ''}</button>
        <button className="fund-chip press" aria-pressed={tab === 'log'} onClick={() => setTab('log')}>Log{log.length ? ` ${log.length}` : ''}</button>
      </div>
      {error && <StateMessage kind="error" message={`Could not load reminders: ${error}`} />}
      {rows === null && !error && <p className="muted">Loading…</p>}

      {rows !== null && tab === 'chase' && (
        <>
          <div className="row">
            <button type="button" className={nActive > 0 ? 'filter-btn press' : 'filter-btn secondary press'} onClick={() => setSheet(true)}
              aria-label={nActive > 0 ? `Filter, ${nActive} active` : 'Filter'}>
              <Icon name="sliders-horizontal" size={18} />Filter{nActive > 0 && <b aria-hidden="true">{nActive}</b>}
            </button>
            {nActive > 0 && <button type="button" className="chip press" onClick={() => setFilters(EMPTY_REMINDER_FILTERS)}><Icon name="x" size={14} /> Clear filters</button>}
            <span className="muted" aria-live="polite">{shown.length} of {rows.length} doors · {fyLabel(OVERDUE_FROM)} to {fyLabel(OVERDUE_TO)}</span>
          </div>
          <ReminderFilterSheet open={sheet} onClose={() => setSheet(false)} roads={roads} value={filters} onApply={setFilters} />
          {shown.length === 0 && <StateMessage kind={rows.length === 0 ? 'empty' : 'nomatch'} message={rows.length === 0 ? 'No overdue doors in these years.' : 'No match.'} />}
          <ul className="card-grid overdue-grid">
            {shown.map((d) => (
              <li key={d.house_no}>
                <div className="house-card surface overdue-card">
                  <Link className="door-tile tile-unpaid" to={`/door?no=${encodeURIComponent(d.house_no)}&tab=subscription`} aria-label={`Door ${d.house_no}, open subscription`}>
                    <strong className="house-no" data-long={d.house_no.length > 5 ? '' : undefined}>{d.house_no}</strong>
                  </Link>
                  <div className="house-main overdue-main">
                    {d.head_name ? <span className="house-head"><Icon name="user" size={16} />{d.head_name}</span> : <span className="house-head muted">Head not set</span>}
                    <strong className="overdue-amount">{formatRupees(d.owed_rupees)} unpaid</strong>
                    <span className="muted overdue-years">{yearsSummary(d.owed_years)}</span>
                    {d.times > 0 && <span className="muted">Reminded {d.times} {d.times === 1 ? 'time' : 'times'}</span>}
                    {d.paid_since_rupees > 0 && <span className="paid-since">Paid {formatRupees(d.paid_since_rupees)} since the last reminder</span>}
                    <SendReminder door={d.house_no} text={reminderForDoor(d.house_no, d.owed_years)} label="Send reminder" lastSentAt={d.last_sent_at}
                      disabledReason={reason} onSent={() => void load()} />
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <section className="coll-card">
            <h2><Icon name="message-circle" size={20} /> Group reminder</h2>
            <pre className="muted group-text">{groupText}</pre>
            <p className="muted">Door numbers are never put in the group message.</p>
            <SendReminder door={null} text={groupText} label="Send group reminder" lastSentAt={lastGroup} disabledReason={reason} onSent={() => void load()} />
            <details><summary>Copy the text instead</summary><CopyReminder text={groupText} label="Copy group reminder" /></details>
          </section>
        </>
      )}

      {rows !== null && tab === 'log' && (
        <>
          <p className="muted">Each entry means an admin opened WhatsApp to send it. It does not show that the message was delivered.</p>
          {log.length === 0 && <StateMessage kind="empty" message="No reminders yet." />}
          <ul className="fund-entries">
            {log.map((e) => (
              <li key={e.id} className="fund-entry">
                <div className="fund-entry-top">
                  <span className="fund-entry-title">{e.kind === 'group' ? 'Group reminder' : `Door ${e.house_no}${e.head_name ? `, ${e.head_name}` : ''}`}</span>
                  <span className="muted">{stamp(e.sent_at)}</span>
                </div>
                <p className="muted fund-entry-meta">
                  Opened WhatsApp{e.sent_by_name ? ` · ${e.sent_by_name}` : ''} · {daysSince(e.sent_at) === 0 ? 'today' : `${daysSince(e.sent_at)} days ago`}
                </p>
                {e.kind === 'door' && e.paid_since_rupees > 0 && <p className="paid-since">Paid {formatRupees(e.paid_since_rupees)} since</p>}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
