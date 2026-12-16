import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { fyLabel, formatDate, isMobileDevice, reminderUrl } from '../lib/fees'
import { indexReminders, reminderPhone, reminderStatus } from '../lib/reminders'
import type { ReminderLast } from '../lib/reminders'
import { OVERDUE_FROM, OVERDUE_TO, formatRupees, isStale, percent, reminderForDoor, reminderForGroup, yearsAfter, yearsSummary } from '../lib/dashboard'
import type { OverdueDoor, YearCollection } from '../lib/dashboard'
import { Icon } from '../components/Icon'
import { WhatsAppIcon } from '../components/WhatsAppIcon'
import './dashboard.css'

type Props = {
  collections: YearCollection[]
  overdue: OverdueDoor[]
  recordedUntil: string | null
  daysStale: number | null
  reminders?: ReminderLast[]
}

/** Copy button. If the clipboard is missing or refuses, shows the text in a read-only box instead. */
function CopyReminder({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle')
  const [justCopied, setJustCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (timer.current) clearTimeout(timer.current)
    }
  }, [])
  const copy = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard')
      await navigator.clipboard.writeText(text)
      if (!mounted.current) return
      setState('copied')
      setJustCopied(true)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => { if (mounted.current) setJustCopied(false) }, 1500)
    } catch {
      if (mounted.current) setState('manual')
    }
  }
  return (
    <>
      <button type="button" className="copy-btn" onClick={copy}>
        <Icon name={justCopied ? 'check' : 'copy'} size={18} className={justCopied ? 'icon-draw' : undefined} /> {label}
      </button>
      <span aria-live="polite" className="visually-hidden">{justCopied ? 'Copied' : ''}</span>
      {state === 'manual' && (
        <textarea
          className="copy-fallback"
          readOnly
          value={text}
          aria-label="Reminder text to copy by hand"
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
    </>
  )
}

/**
 * Opens WhatsApp with the text ready and logs that it was sent. Within a week of the last one it asks first.
 * The log records that an admin opened WhatsApp to send, not that WhatsApp delivered it.
 */
function SendReminder({ text, label, door, lastSentAt, onSent }: {
  text: string; label: string; door: string | null; lastSentAt: string | null; onSent: (key: string, at: string) => void
}) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const status = reminderStatus(lastSentAt)
  const mobile = isMobileDevice(navigator.userAgent, navigator.maxTouchPoints)

  async function send() {
    if (status.recent && !confirming) { setConfirming(true); return }
    setConfirming(false); setBusy(true); setError(null)
    // Open the tab now (a tap is needed for it to be allowed), point it at the chat once the phone number is known.
    const tab = window.open('', '_blank')
    if (tab) tab.opener = null
    try {
      let phone: string | null = null
      if (door) {
        const { data } = await supabase.rpc('household_detail', { p_house_no: door })
        phone = reminderPhone((data as { is_head?: boolean; phones?: string[] | null }[] | null) ?? [])
      }
      const url = reminderUrl(phone, text, mobile)
      if (tab) tab.location.href = url; else window.location.href = url
      const { data: at, error: err } = await supabase.rpc('log_reminder', door ? { p_kind: 'door', p_house_no: door } : { p_kind: 'group' })
      if (err) throw err
      onSent(door ?? 'group', String(at))
    } catch (e) {
      setError(e instanceof Error ? `Opened WhatsApp, but could not record it: ${e.message}` : 'Opened WhatsApp, but could not record it.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="send-reminder">
      <button type="button" className={confirming ? 'wa-btn confirming press' : 'wa-btn press'} onClick={send} disabled={busy}>
        <WhatsAppIcon size={20} color="currentColor" /> {confirming ? `Reminded ${status.days === 0 ? 'today' : `${status.days} day${status.days === 1 ? '' : 's'} ago`}. Send again?` : label}
      </button>
      {confirming && <button type="button" className="link press" onClick={() => setConfirming(false)}>Cancel</button>}
      <small className={status.recent ? 'muted reminded-recent' : 'muted'}>{status.text}</small>
      {error && <small className="error" role="alert">{error}</small>}
    </div>
  )
}

export default function CollectionsTab({ collections, overdue, recordedUntil, daysStale, reminders = [] }: Props) {
  const [sent, setSent] = useState<Record<string, string>>({})
  const idx = indexReminders(reminders)
  const lastFor = (key: string) => sent[key] ?? (key === 'group' ? idx.group?.last_sent_at : idx.byDoor[key]?.last_sent_at) ?? null
  const onSent = (key: string, at: string) => setSent((m) => ({ ...m, [key]: at }))
  const latestYear = collections.length ? Math.max(...collections.map((c) => c.year)) : null
  const stale = isStale(daysStale)
  const until = recordedUntil ? ` after ${formatDate(recordedUntil)}` : ''
  const shown = overdue.length
  const totalDoors = overdue.length ? Math.max(...overdue.map((d) => d.total_doors)) : 0
  const range = `${fyLabel(OVERDUE_FROM)} to ${fyLabel(OVERDUE_TO)}`
  const later = yearsAfter(collections, OVERDUE_TO).map((y) => fyLabel(y))
  const laterNote = later.length
    ? `${later.join(' and ')} ${later.length === 1 ? 'looks' : 'look'} low because receipts${until} are not loaded yet. `
    : ''
  const groupText = reminderForGroup({ fromYear: OVERDUE_FROM, toYear: OVERDUE_TO, recordedUntil })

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

      <section className="coll-card">
        <h2><Icon name="list-checks" size={20} /> Longest overdue doors ({range})</h2>
        <p className="muted">
          The ranking covers {range} only. Later years are left out until newer receipts are loaded.
        </p>
        {overdue.length === 0
          ? <p className="muted">No overdue doors in these years.</p>
          : (
            <>
              <p>Showing {shown} of {totalDoors} doors</p>
              <ul className="card-grid overdue-grid">
                {overdue.map((d) => (
                  <li key={d.house_no}>
                    <div className="house-card surface overdue-card">
                      <Link className="door-tile tile-unpaid" to={`/door?no=${encodeURIComponent(d.house_no)}&tab=subscription`}
                        aria-label={`Door ${d.house_no}, open subscription`}>
                        <strong className="house-no" data-long={d.house_no.length > 5 ? '' : undefined}>{d.house_no}</strong>
                      </Link>
                      <div className="house-main overdue-main">
                        {d.head_name
                          ? <span className="house-head"><Icon name="user" size={16} />{d.head_name}</span>
                          : <span className="house-head muted">Head not set</span>}
                        {typeof d.owed_rupees === 'number' && <strong className="overdue-amount">{formatRupees(d.owed_rupees)} unpaid</strong>}
                        <span className="muted overdue-years">{yearsSummary(d.owed_years)}</span>
                        <SendReminder door={d.house_no} text={reminderForDoor(d.house_no, d.owed_years)} label="Send reminder" lastSentAt={lastFor(d.house_no)} onSent={onSent} />
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
      </section>

      <section className="coll-card">
        <h2><Icon name="message-circle" size={20} /> Group reminder</h2>
        <pre className="muted group-text">{groupText}</pre>
        <p className="muted">Door numbers are never put in the group message.</p>
        <SendReminder door={null} text={groupText} label="Send group reminder" lastSentAt={lastFor('group')} onSent={onSent} />
        <details><summary>Copy the text instead</summary><CopyReminder text={groupText} label="Copy group reminder" /></details>
      </section>
    </>
  )
}
