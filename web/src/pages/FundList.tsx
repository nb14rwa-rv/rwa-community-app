import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import { formatRupees } from '../lib/dashboard'
import { formatDate } from '../lib/fees'
import { attentionNotes, groupFunds, type FundEvent } from '../lib/funds'
import type { FundOverview } from './EventFundCards'
import './funds.css'

/** Admin: every place money sits. General funds first, then open events, then closed ones by financial year. */
export default function FundList({ onOpen }: { onOpen: (id: string) => void }) {
  const [data, setData] = useState<{ overview: FundOverview[]; events: FundEvent[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)

  useEffect(() => {
    let cancelled = false
    Promise.all([
      supabase.rpc('event_fund_overview'),
      supabase.from('events').select('id,title,starts_on,funds_closed_on').order('starts_on', { ascending: false }),
    ]).then(([o, e]) => {
      if (cancelled) return
      setError(o.error?.message ?? e.error?.message ?? null)
      setData({ overview: (o.data as FundOverview[] | null) ?? [], events: (e.data as FundEvent[] | null) ?? [] })
    })
    return () => { cancelled = true }
  }, [])

  if (data === null) return <p className="muted">Loading…</p>
  if (error) return <p className="error" role="alert">Could not load the funds. {error}</p>
  const { general, open, startable, closed } = groupFunds(data.overview, data.events)

  const item = (id: string, title: string, row: FundOverview | null, note: string) => {
    const waiting = row ? attentionNotes(row) : []
    return (
      <li key={id}>
        <button type="button" className="fund-row press" onClick={() => onOpen(id)}>
          <span className="fund-row-main">
            <strong>{title}</strong>
            <span className="muted">{note}</span>
            {waiting.length > 0 && <span className="fund-attention"><Icon name="triangle-alert" size={16} />{waiting.join(' · ')}</span>}
          </span>
          <span className={`fund-amt${row && row.balance < 0 ? ' neg' : ''}`}>{formatRupees(row?.balance ?? 0)}</span>
          <Icon name="chevron-right" size={18} />
        </button>
      </li>
    )
  }
  const donors = (n: number) => `${n} ${n === 1 ? 'donor' : 'donors'}`

  return (
    <div className="fund-admin">
      <ul className="fund-list">{item('general', 'General funds', general, 'Not tied to an event')}</ul>

      <h3 className="fund-h">Open events</h3>
      {open.length === 0 && <p className="muted">No event has money yet.</p>}
      <ul className="fund-list">{open.map(({ event, row }) => item(event.id, event.title, row, `${formatDate(event.starts_on)} · ${donors(row.donors)}`))}</ul>

      {startable.length > 0 && (
        <>
          <button type="button" className="secondary press" aria-expanded={starting} onClick={() => setStarting(!starting)}>Start funds for an event</button>
          {starting && <ul className="fund-list">{startable.map((e) => item(e.id, e.title, null, formatDate(e.starts_on)))}</ul>}
        </>
      )}

      {closed.length > 0 && <h3 className="fund-h">Closed events</h3>}
      {closed.map((g) => (
        <details key={g.fy} className="more">
          <summary>{g.fy} ({g.items.length})</summary>
          <ul className="fund-list">{g.items.map(({ event, row }) => item(event.id, event.title, row, formatDate(event.starts_on)))}</ul>
        </details>
      ))}
    </div>
  )
}
