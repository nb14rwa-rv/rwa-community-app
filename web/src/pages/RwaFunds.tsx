import { supabase } from '../lib/supabase'
import StateMessage from '../components/StateMessage'
import { useRwaRows } from '../lib/useRwaRows'
import { formatRupees } from '../lib/dashboard'
import { carriedNote, sortSummaries, type FundSummary } from '../lib/funds'
import { formatDate } from '../lib/fees'
import EventFundsSection from './EventFundsSection'
import './rwa.css'

const query = () => supabase.rpc('event_funds_summary') as unknown as PromiseLike<{ data: FundSummary[] | null; error: { message: string } | null }>

/** Residents: what came in and went out for each event, totals only, never names or doors. Admins get the full ledger instead. */
export default function RwaFunds({ isAdmin }: { isAdmin: boolean }) {
  const { rows, error } = useRwaRows<FundSummary>(query)
  if (isAdmin) return <EventFundsSection />
  if (rows === null) return <p className="muted">Loading…</p>
  if (error) return <StateMessage kind="error" message={`Could not load the funds. ${error}`} />
  const list = sortSummaries(rows)
  if (list.length === 0) return <StateMessage kind="empty" message="No funds yet. Donations and spending for events will show here as totals." />
  return (
    <div className="rwa-list">
      <p className="muted">Totals only. Who gave is never shown.</p>
      {list.map((f) => (
        <section key={f.event_id ?? 'general'} className="card surface fund-card">
          <h3>{f.title}</h3>
          {f.starts_on && <small className="muted">{formatDate(f.starts_on)}</small>}
          <dl className="fund-nums">
            <div><dt>Collected</dt><dd>{formatRupees(f.collected)}</dd></div>
            <div><dt>Spent</dt><dd>{formatRupees(f.spent)}</dd></div>
            <div><dt>Balance</dt><dd className={f.balance < 0 ? 'neg' : undefined}>{formatRupees(f.balance)}</dd></div>
          </dl>
          {f.closed && <small className="muted">{carriedNote(f.carried)}</small>}
        </section>
      ))}
    </div>
  )
}
