import { useState, type CSSProperties } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useHouseholdDetail } from '../lib/useHouseholdDetail'
import { ageGenderText, relativeText, telHref } from '../lib/memberFormat'
import { dobLabel } from '../lib/dob'
import { useHouseholdFees } from '../lib/useHouseholdFees'
import { Icon } from '../components/Icon'
import StateMessage from '../components/StateMessage'
import SubscriptionTab from './SubscriptionTab'
import AddFamilyMember from './AddFamilyMember'
import AddDoor from './AddDoor'
import MemberActions from './MemberActions'
import DirectoryVisibility from './DirectoryVisibility'
import PendingRequests from './PendingRequests'
import RegisterPayer from './RegisterPayer'
import { useDoorMembers } from '../lib/useDoorMembers'
import DoorListings from './DoorListings'
import DoorDonations from './DoorDonations'
import { profileGaps, useMemberProfiles, type Profile } from '../lib/memberProfile'
import './subscription.css'

/** `doors` is set when this is a resident's Home: it picks the door from ?no= (own doors only) and drops the back link. */
export default function HouseholdDetail({ isAdmin = false, doors }: { isAdmin?: boolean; doors?: string[] }) {
  const [params, setParams] = useSearchParams()
  const asked = params.get('no')?.trim() ?? ''
  const houseNo = doors ? (doors.includes(asked) ? asked : doors[0] ?? '') : asked
  const switchDoor = (d: string) => {
    const next = new URLSearchParams(params)
    next.set('no', d)
    setParams(next, { replace: true })
  }
  // Keyed so moving to another door remounts and starts from the loading state.
  return (
    <>
      {doors && doors.length > 1 && (
        <div className="row" role="group" aria-label="Door">
          {doors.map((d) => (
            <button key={d} type="button" className={`press${d === houseNo ? '' : ' secondary'}`} aria-pressed={d === houseNo} onClick={() => switchDoor(d)}>Door {d}</button>
          ))}
        </div>
      )}
      <Detail key={houseNo} houseNo={houseNo} isAdmin={isAdmin} home={!!doors} />
    </>
  )
}

function Detail({ houseNo, isAdmin, home = false }: { houseNo: string; isAdmin: boolean; home?: boolean }) {
  const { members, status, error, retry } = useHouseholdDetail(houseNo)
  const fees = useHouseholdFees(houseNo)
  const door = useDoorMembers(members.map((m) => m.person_id), isAdmin)
  const profiles = useMemberProfiles(houseNo, isAdmin || fees.access === 'yes')
  const [params, setParams] = useSearchParams()
  const showTabs = fees.access === 'yes'
  // RWA subscription is the default tab; ?tab=family selects the family list.
  const tab = showTabs && params.get('tab') === 'family' ? 'family' : showTabs ? 'subscription' : 'family'
  const phones: Record<string, string> = {}
  for (const m of members) {
    const p = (m.phones ?? []).find((x) => x.trim() !== '')
    if (p) phones[m.person_id] = p
  }
  const selectTab = (t: 'family' | 'subscription') => {
    const next = new URLSearchParams(params)
    if (t === 'family') next.set('tab', 'family')
    else next.delete('tab')
    setParams(next, { replace: true })
  }

  return (
    <div className="household-detail">
      {!home && <Link className="back-link" to={isAdmin ? '/directory?tab=people' : '/'}><Icon name="arrow-left" size={18} />{isAdmin ? 'Back to directory' : 'Back to home'}</Link>}
      <h1>{houseNo ? `Door ${houseNo}` : 'Door'}</h1>

      {showTabs && (
        <div className="seg glass" role="tablist" style={{ '--seg-i': tab === 'family' ? 1 : 0 } as CSSProperties}>
          <span className="seg-indicator" aria-hidden="true" />
          <button role="tab" className="seg-tab" id="tab-subscription" aria-selected={tab === 'subscription'} aria-controls="panel-main" onClick={() => selectTab('subscription')}>RWA subscription</button>
          <button role="tab" className="seg-tab" id="tab-family" aria-selected={tab === 'family'} aria-controls="panel-main" onClick={() => selectTab('family')}>Family</button>
        </div>
      )}

      {tab === 'subscription'
        ? <div role="tabpanel" id="panel-main" aria-labelledby="tab-subscription"><SubscriptionTab fees={fees} houseNo={houseNo} isAdmin={isAdmin} phones={phones} />{fees.access === 'yes' && <DoorDonations houseNo={houseNo} />}</div>
        : showTabs
          ? <div role="tabpanel" id="panel-main" aria-labelledby="tab-family"><Family houseNo={houseNo} canAdd={isAdmin || fees.access === 'yes'} members={members} status={status} error={error} retry={retry} isAdmin={isAdmin} memberTypes={door.byPerson} profiles={profiles.byPerson} ownDoor={fees.access === 'yes'} onAdded={() => { fees.retry(); door.reload(); profiles.reload() }} /></div>
          : <Family houseNo={houseNo} canAdd={isAdmin || fees.access === 'yes'} members={members} status={status} error={error} retry={retry} isAdmin={isAdmin} memberTypes={door.byPerson} profiles={profiles.byPerson} ownDoor={fees.access === 'yes'} onAdded={() => { fees.retry(); door.reload(); profiles.reload() }} />}
    </div>
  )
}

type DetailState = ReturnType<typeof useHouseholdDetail>

function Family({ houseNo, members, status, error, retry, isAdmin = false, canAdd = false, memberTypes = {}, profiles = {}, ownDoor = false, onAdded }: Pick<DetailState, 'members' | 'status' | 'error' | 'retry'> & { houseNo: string; isAdmin?: boolean; canAdd?: boolean; memberTypes?: Record<string, 'LM' | 'AM'>; profiles?: Record<string, Profile>; ownDoor?: boolean; onAdded?: () => void }) {
  // Hidden for this visit only: this page never writes anything to the device.
  const [dismissed, setDismissed] = useState(false)
  const [reqKey, setReqKey] = useState(0)
  const gaps = profileGaps(members, profiles)
  const showPrompt = status === 'ready' && ownDoor && !dismissed && gaps.length > 0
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

        {showPrompt && (
          <div className="profile-prompt surface" role="note">
            <div>
              <strong>Complete your family&apos;s details</strong>
              <p className="muted">Add each adult&apos;s occupation and blood group if you like. Nothing is required, and nothing is shared unless you switch it on. Use Edit on a person&apos;s card.</p>
            </div>
            <button className="secondary press" onClick={() => setDismissed(true)}>Not now</button>
          </div>
        )}

        {status === 'ready' && members.length > 0 && (
          <ul className="member-list">
            {members.map((m) => {
              const ageGender = ageGenderText(m.age, m.gender)
              const born = dobLabel(m.dob, m.dob_estimated)
              const relative = relativeText(m.relative_type, m.relative_name)
              const phones = (m.phones ?? []).filter((p) => p.trim() !== '')
              return (
                <li key={m.person_id} className="member-card surface">
                  <div className="member-name">
                    <strong>{m.full_name}</strong>
                    {m.is_head && <span className="tag head-tag"><Icon name="star" size={14} />Head</span>}
                    {!m.confirmed && <span className="tag">not confirmed yet</span>}
                    {isAdmin && memberTypes[m.person_id] && <span className="tag">{memberTypes[m.person_id] === 'LM' ? 'Life member' : 'Associate member'}</span>}
                  </div>
                  {(ageGender || born || relative) && (
                    <div className="member-meta">
                      {ageGender && <span>{ageGender}</span>}
                      {born && <span>Born {born}</span>}
                      {relative && <span>{relative}</span>}
                    </div>
                  )}
                  {(profiles[m.person_id]?.occupation || profiles[m.person_id]?.blood_group) && (
                    <div className="member-profile">
                      {profiles[m.person_id]?.occupation && <span>{profiles[m.person_id]?.occupation}</span>}
                      {profiles[m.person_id]?.blood_group && <span className="tag">Blood {profiles[m.person_id]?.blood_group}</span>}
                      {profiles[m.person_id]?.share_blood_donor && <span className="tag donor-tag">Donor</span>}
                    </div>
                  )}
                  {phones.map((p) => (
                    <div key={p}><a className="phone-link" href={telHref(p)}><Icon name="phone" size={16} />{p}</a></div>
                  ))}
                  {canAdd && <div className="member-foot">
                  {m.is_head && <DirectoryVisibility personId={m.person_id} houseNo={houseNo} hasPhone={phones.length > 0} />}
                  <MemberActions member={m} houseNo={houseNo} isAdmin={isAdmin} profile={profiles[m.person_id]} key={`${m.person_id}-${profiles[m.person_id]?.occupation ?? ''}-${profiles[m.person_id]?.blood_group ?? ''}-${profiles[m.person_id]?.share_blood_donor ?? ''}-${profiles[m.person_id]?.share_occupation ?? ''}`} onChanged={() => { setReqKey((k) => k + 1); retry(); onAdded?.() }} />
                  </div>}
                </li>
              )
            })}
          </ul>
        )}

        {status === 'ready' && isAdmin && members.length > 0 && (
          <DoorListings members={members.map((m) => ({ person_id: m.person_id, full_name: m.full_name }))} defaultDoor={houseNo} />
        )}

        {status === 'ready' && ownDoor && !isAdmin && <PendingRequests houseNo={houseNo} reloadKey={reqKey} />}
        {status === 'ready' && canAdd && <AddFamilyMember houseNo={houseNo} isAdmin={isAdmin} onAdded={() => { setReqKey((k) => k + 1); retry(); onAdded?.() }} />}
        {status === 'ready' && isAdmin && (
          <RegisterPayer
            candidates={members.filter((m) => !memberTypes[m.person_id]).map((m) => ({ person_id: m.person_id, full_name: m.full_name }))}
            onDone={() => { retry(); onAdded?.() }}
          />
        )}
        {status === 'ready' && isAdmin && <AddDoor houseNo={houseNo} />}
    </>
  )
}
