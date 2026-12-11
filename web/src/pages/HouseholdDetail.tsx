import { Link, useSearchParams } from 'react-router-dom'
import { useHouseholdDetail } from '../lib/useHouseholdDetail'
import { ageGenderText, relativeText, telHref } from '../lib/memberFormat'
import { useHouseholdFees } from '../lib/useHouseholdFees'
import SubscriptionTab from './SubscriptionTab'
import './subscription.css'

export default function HouseholdDetail() {
  const [params] = useSearchParams()
  const houseNo = params.get('no')?.trim() ?? ''
  // Keyed so moving to another door remounts and starts from the loading state.
  return <Detail key={houseNo} houseNo={houseNo} />
}

function Detail({ houseNo }: { houseNo: string }) {
  const { members, status, error, retry } = useHouseholdDetail(houseNo)
  const fees = useHouseholdFees(houseNo)
  const [params, setParams] = useSearchParams()
  const showTabs = fees.access === 'yes'
  const tab = showTabs && params.get('tab') === 'subscription' ? 'subscription' : 'family'
  const selectTab = (t: 'family' | 'subscription') => {
    const next = new URLSearchParams(params)
    if (t === 'subscription') next.set('tab', 'subscription')
    else next.delete('tab')
    setParams(next, { replace: true })
  }

  return (
    <div className="household-detail">
      <Link className="back-link" to="/">← Back to households</Link>
      <h1>{houseNo ? `Door ${houseNo}` : 'Door'}</h1>

      {showTabs && (
        <div className="tabs" role="tablist">
          <button role="tab" className="tab" id="tab-family" aria-selected={tab === 'family'} aria-controls="panel-main" onClick={() => selectTab('family')}>Family</button>
          <button role="tab" className="tab" id="tab-subscription" aria-selected={tab === 'subscription'} aria-controls="panel-main" onClick={() => selectTab('subscription')}>RWA subscription</button>
        </div>
      )}

      {tab === 'subscription'
        ? <div role="tabpanel" id="panel-main" aria-labelledby="tab-subscription"><SubscriptionTab fees={fees} /></div>
        : showTabs
          ? <div role="tabpanel" id="panel-main" aria-labelledby="tab-family"><Family members={members} status={status} error={error} retry={retry} /></div>
          : <Family members={members} status={status} error={error} retry={retry} />}
    </div>
  )
}

type DetailState = ReturnType<typeof useHouseholdDetail>

function Family({ members, status, error, retry }: Pick<DetailState, 'members' | 'status' | 'error' | 'retry'>) {
  return (
    <>
        {status === 'loading' && (
          <div className="member-list" aria-busy="true" aria-label="Loading details">
            {Array.from({ length: 3 }, (_, i) => <div key={i} className="member-card skeleton" aria-hidden="true" />)}
          </div>
        )}

        {status === 'error' && (
          <div className="card" role="alert">
            {typeof navigator !== 'undefined' && !navigator.onLine
              ? <p>Needs a connection to load the list.</p>
              : <p className="error">{error}</p>}
            <button onClick={retry}>Retry</button>
          </div>
        )}

        {status === 'ready' && members.length === 0 && (
          <p className="muted">No details available for this door.</p>
        )}

        {status === 'ready' && members.length > 0 && (
          <ul className="member-list">
            {members.map((m) => {
              const ageGender = ageGenderText(m.age, m.gender)
              const relative = relativeText(m.relative_type, m.relative_name)
              const phones = (m.phones ?? []).filter((p) => p.trim() !== '')
              return (
                <li key={m.person_id} className="member-card">
                  <div className="member-name">
                    <strong>{m.full_name}</strong>
                    {m.is_head && <span className="tag">Head of family</span>}
                    {!m.confirmed && <span className="tag">not confirmed yet</span>}
                  </div>
                  {ageGender && <div>{ageGender}</div>}
                  {relative && <div>{relative}</div>}
                  {phones.map((p) => (
                    <div key={p}><a className="phone-link" href={telHref(p)}>{p}</a></div>
                  ))}
                </li>
              )
            })}
          </ul>
        )}
    </>
  )
}
