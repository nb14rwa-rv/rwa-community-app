import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { formatRupees } from '../lib/dashboard'
import { formatDate } from '../lib/fees'
import { pctOf } from '../lib/budget'
import { donorSplit, lapsedDonorMessage } from '../lib/donors'

type Insights = {
  donors: number; new_donors: number; repeat_donors: number; lapsed_donors: number; from_roll: number; outside: number
  owners: number; tenants: number; band_label: string; band_count: number
}
type Donor = { donor_key: string; donor_name: string; house_no: string | null; possible_match: boolean; total: number; gifts: number; events_given: number; last_gift_on: string }

/** Admin donor insights for one event, or the current financial year when eventId is null. Names show only here and in the ledger. */
export default function DonorsPanel({ eventId }: { eventId: string | null }) {
  const [ins, setIns] = useState<Insights[] | null>(null)
  const [top, setTop] = useState<Donor[]>([])
  const [lapsed, setLapsed] = useState<Donor[]>([])
  const [never, setNever] = useState<string[] | null>(null)
  const [showNever, setShowNever] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let cancelled = false
    Promise.all([
      supabase.rpc('donor_insights', { p_event_id: eventId }),
      supabase.rpc('donor_list', { p_kind: 'top', p_event_id: eventId }),
      supabase.rpc('donor_list', { p_kind: 'lapsed', p_event_id: eventId }),
      supabase.rpc('never_donated_doors'),
    ]).then(([i, t, l, n]) => {
      if (cancelled) return
      setIns((i.data as Insights[] | null) ?? [])
      setTop((t.data as Donor[] | null) ?? [])
      setLapsed((l.data as Donor[] | null) ?? [])
      setNever(((n.data as { house_no: string }[] | null) ?? []).map((r) => r.house_no))
    })
    return () => { cancelled = true }
  }, [eventId])

  if (!ins || ins.length === 0) return null
  const s = ins[0]
  const maxBand = Math.max(1, ...ins.map((b) => b.band_count))
  const maxTop = Math.max(1, ...top.map((d) => d.total))
  const who = donorSplit(s.from_roll, s.outside)

  async function copy() {
    try { await navigator.clipboard.writeText(lapsedDonorMessage()); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { /* clipboard blocked */ }
  }

  return (
    <div className="card surface donors-panel">
      <h3 className="demo-sub">Donors {eventId === null ? 'this financial year' : 'for this event'}</h3>
      <div className="tiles">
        <Count label="Donors" n={s.donors} />
        <Count label="New" n={s.new_donors} />
        <Count label="Repeat" n={s.repeat_donors} />
        <Count label="Lapsed" n={s.lapsed_donors} />
      </div>

      <h4 className="fund-sub">Gift size</h4>
      <ul className="cmp-rows">
        {ins.map((b) => (
          <li key={b.band_label} className="cmp-row" title={`${b.band_label}: ${b.band_count}`}>
            <span className="cmp-name">{b.band_label}</span>
            <span className="cmp-bars"><span className="cmp-bar cmp-plan" style={{ width: `${pctOf(b.band_count, maxBand)}%` }} /></span>
            <span className="cmp-n">{b.band_count}</span>
          </li>
        ))}
      </ul>

      {s.donors > 0 && (
        <>
          <h4 className="fund-sub">Who gives</h4>
          <div className="demo-split" role="img" aria-label={`${s.from_roll} on the roll, ${s.outside} outside`}>
            {s.from_roll > 0 && <span className="demo-seg demo-f" style={{ flexGrow: s.from_roll }} />}
            {s.outside > 0 && <span className="demo-seg demo-m" style={{ flexGrow: s.outside }} />}
          </div>
          <ul className="demo-legend">
            <li><span className="demo-dot demo-f" aria-hidden="true" />On the roll <strong>{s.from_roll}</strong> <span className="muted">{who.first}%</span></li>
            <li><span className="demo-dot demo-m" aria-hidden="true" />Outside <strong>{s.outside}</strong> <span className="muted">{who.second}%</span></li>
            {(s.owners > 0 || s.tenants > 0) && <li className="muted">{s.owners} owners · {s.tenants} tenants</li>}
          </ul>
        </>
      )}

      {top.length > 0 && (
        <>
          <h4 className="fund-sub">Top donors</h4>
          <ul className="cmp-rows">
            {top.map((d) => (
              <li key={d.donor_key} className="cmp-row" title={`${d.donor_name}: ${formatRupees(d.total)}`}>
                <span className="cmp-name">{d.donor_name}{d.house_no ? ` (${d.house_no})` : ''}{d.possible_match ? ' · possible match' : ''}</span>
                <span className="cmp-bars"><span className="cmp-bar cmp-in" style={{ width: `${pctOf(d.total, maxTop)}%` }} /></span>
                <span className="cmp-n">{formatRupees(d.total)}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {lapsed.length > 0 && (
        <details className="demo-details">
          <summary>Lapsed donors ({lapsed.length}{lapsed.length === 50 ? '+' : ''})</summary>
          <ul className="lapsed-list">
            {lapsed.map((d) => (
              <li key={d.donor_key}>
                <strong>{d.donor_name}</strong>{d.house_no ? ` (${d.house_no})` : ''}{d.possible_match ? ' · possible match' : ''}
                <span className="muted"> · last gave {formatDate(d.last_gift_on)} · {formatRupees(d.total)} in {d.events_given} {d.events_given === 1 ? 'event' : 'events'}</span>
              </li>
            ))}
          </ul>
          <button className="secondary press" onClick={copy}>{copied ? 'Copied' : 'Copy a message for the group'}</button>
        </details>
      )}

      {never !== null && (
        <details className="demo-details" open={showNever} onToggle={(e) => setShowNever((e.target as HTMLDetailsElement).open)}>
          <summary>Doors that have not donated: {never.length}</summary>
          <p className="muted">Door numbers only. Tenants and others may give in other ways.</p>
          <p>{never.join(', ')}</p>
        </details>
      )}
    </div>
  )
}

function Count({ label, n }: { label: string; n: number }) {
  return (
    <div className="tile tone-neutral">
      <span className="tile-label">{label}</span>
      <span className="tile-value">{n}</span>
    </div>
  )
}
