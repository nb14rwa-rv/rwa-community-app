import type { CSSProperties } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useHouseholdDetail } from '../lib/useHouseholdDetail'
import { ageGenderText, relativeText, telHref } from '../lib/memberFormat'
import { useHouseholdFees } from '../lib/useHouseholdFees'
import { Icon } from '../components/Icon'
import StateMessage from '../components/StateMessage'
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
      <Link className="back-link" to="/"><Icon name="arrow-left" size={18} />Back to households</Link>
      <h1>{houseNo ? `Door ${houseNo}` : 'Door'}</h1>

      {showTabs && (
        <div className="seg glass" role="tablist" style={{ '--seg-i': tab === 'subscription' ? 1 : 0 } as CSSProperties}>
          <span className="seg-indicator" aria-hidden="true" />
          <button role="tab" className="seg-tab" id="tab-family" aria-selected={tab === 'family'} aria-controls="panel-main" onClick={() => selectTab('family')}>Family</button>
          <button role="tab" className="seg-tab" id="tab-subscription" aria-selected={tab === 'subscription'} aria-controls="panel-main" onClick={() => selectTab('subscription')}>RWA subscription</button>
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
            {Array.from({ length: 3 }, (_, i) => <div key={i} className="member-card surface skeleton" aria-hidden="true" />)}
          </div>
        )}

        {status === 'error' && (
          typeof navigator !== 'undefined' && !navigator.onLine
            ? <StateMessage kind="offline" message="Needs a connection to load the list." onRetry={retry} />
            : <StateMessage kind="error" message={error ?? 'Could not load the details.'} onRetry={retry} />
        )}

        {status === 'ready' && members.length === 0 && (
          <StateMessage kind="empty" message="No details available for this door." />
        )}

        {status === 'ready' && members.length > 0 && (
          <ul className="member-list">
            {members.map((m) => {
              const ageGender = ageGenderText(m.age, m.gender)
              const relative = relativeText(m.relative_type, m.relative_name)
              const phones = (m.phones ?? []).filter((p) => p.trim() !== '')
              return (
                <li key={m.person_id} className="member-card surface">
                  <div className="member-name">
                    <strong>{m.full_name}</strong>
                    {m.is_head && <span className="tag head-tag"><Icon name="star" size={14} />Head</span>}
                    {!m.confirmed && <span className="tag">not confirmed yet</span>}
                  </div>
                  {ageGender && <div>{ageGender}</div>}
                  {relative && <div>{relative}</div>}
                  {phones.map((p) => (
                    <div key={p}><a className="phone-link" href={telHref(p)}><Icon name="phone" size={16} />{p}</a></div>
                  ))}
                </li>
              )
            })}
          </ul>
        )}
    </>
  )
}
