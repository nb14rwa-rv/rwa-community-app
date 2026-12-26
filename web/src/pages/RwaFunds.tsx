import { supabase } from '../lib/supabase'
import StateMessage from '../components/StateMessage'
import { useRwaRows } from '../lib/useRwaRows'
import { formatRupees } from '../lib/dashboard'
import { carriedNote, sortSummaries, type FundSummary } from '../lib/funds'
import { formatDate } from '../lib/fees'
import EventFundsSection, { type FundView } from './EventFundsSection'
import FundList from './FundList'
import { useSearchParams } from 'react-router-dom'
import './rwa.css'

const query = () => supabase.rpc('event_funds_summary') as unknown as PromiseLike<{ data: FundSummary[] | null; error: { message: string } | null }>

/** Residents: what came in and went out for each event, totals only, never names or doors. Admins get the full ledger instead. */
export default function RwaFunds({ isAdmin }: { isAdmin: boolean }) {
  return isAdmin ? <AdminFunds /> : <ResidentFunds />
}

/** The list, or the one event named in the address, so the phone's back button returns to the list. */
function AdminFunds() {
  const [params, setParams] = useSearchParams()
  const fund = params.get('fund')
  const go = (id: string | null, view?: FundView, replace = false) => {
    const next = new URLSearchParams({ tab: 'funds' })
    if (id) next.set('fund', id)
    if (view && view !== 'money') next.set('view', view)
    setParams(next, { replace })
  }
  if (!fund) return <FundList onOpen={(id) => go(id)} />
  return <EventFundsSection key={fund} eventId={fund === 'general' ? null : fund} view={(params.get('view') as FundView | null) ?? 'money'}
    onView={(v) => go(fund, v, true)} onBack={() => go(null, undefined, true)} />
}

function ResidentFunds() {
  const { rows, error } = useRwaRows<FundSummary>(query)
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
