import { useState } from 'react'
import './subscription.css'
import PayQr from './PayQr'
import RecordPayment from './RecordPayment'
import PaymentHistory from './PaymentHistory'
import ClaimPaid from './ClaimPaid'
import ClaimStatus from './ClaimStatus'
import { useHouseholdClaims } from '../lib/useHouseholdClaims'
import { CONFIRM_WITHIN_DAYS, claimableAmount, committeeWhatsappDisplay, latestRejected } from '../lib/claims'
import { Icon } from '../components/Icon'
import { WhatsAppIcon } from '../components/WhatsAppIcon'
import type { HouseholdFees } from '../lib/useHouseholdFees'
import {
  dueAmount, formatDate, fyLabel, groupByPerson, paidDetail, outstandingTotal, upiUri,
  personOutstanding, combinedPaymentNote, reminderMessage, reminderUrl, isMobileDevice,
} from '../lib/fees'

type Props = {
  fees: HouseholdFees
  /** The door these fees belong to (its payment claims are loaded for it). */
  houseNo: string
  /** Admins only: shows the Remind button. */
  isAdmin?: boolean
  /** First phone per person_id, used to open the right chat. Optional; without it the admin picks the chat. */
  phones?: Record<string, string>
}

export default function SubscriptionTab({ fees, houseNo, isAdmin = false, phones = {} }: Props) {
  const { status, rows, recordedUntil, error, retry } = fees
  const [recording, setRecording] = useState<string | null>(null)
  const [claiming, setClaiming] = useState<string | null>(null)
  const { claims, reload: reloadClaims } = useHouseholdClaims(houseNo)
  const [version, setVersion] = useState(0)
  const refresh = () => { setRecording(null); setVersion((v) => v + 1); retry() }
  const vpa = (import.meta.env.VITE_UPI_ID as string | undefined)?.trim() ?? ''
  const payee = (import.meta.env.VITE_UPI_PAYEE as string | undefined)?.trim() || 'RWA'

  if (status === 'loading') {
    return (
      <div className="member-list" aria-busy="true" aria-label="Loading subscription">
        {Array.from({ length: 2 }, (_, i) => <div key={i} className="member-card skeleton" aria-hidden="true" />)}
      </div>
    )
  }

  if (status === 'error') {
    return (
      <div className="card" role="alert">
        {typeof navigator !== 'undefined' && !navigator.onLine
          ? <p>Needs a connection to load the subscription.</p>
          : <p className="error">{error}</p>}
        <button onClick={retry}>Retry</button>
      </div>
    )
  }

  if (rows.length === 0) {
    return <p className="muted">No subscription charges for this house.</p>
  }

  const groups = groupByPerson(rows)
  const keyOf = (r: (typeof rows)[number]) => `${r.person_id}-${r.fee_type}-${r.year}`

  return (
    <div className="subscription">
      <section className="glass-hero fee-hero">
        <Icon name="indian-rupee" size={28} className="icon-draw" />
        <p className={`fee-total${outstandingTotal(rows) === 0 ? ' clear' : ''}`}><strong>Outstanding: Rs {outstandingTotal(rows)}</strong></p>
      </section>
      {claims.some((c) => c.status === 'pending') && (
        <p className="muted">Rs {claims.reduce((n, c) => (c.status === 'pending' ? n + c.amount : n), 0)} awaiting confirmation</p>
      )}
      {isAdmin && recordedUntil && <p className="muted">Payments recorded up to {formatDate(recordedUntil)}</p>}
      {!vpa && <p className="muted">Online payment isn't set up yet. Ask the committee.</p>}

      {groups.map((g) => {
        const unpaid = g.years.filter((r) => !r.paid && dueAmount(r) > 0)
        const due = personOutstanding(g.years)
        const claimable = claimableAmount(due, claims, g.person_id)
        const canPay = claimable > 0 && vpa !== ''
        const pendingClaims = claims.filter((c) => c.person_id === g.person_id && c.status === 'pending')
        const rejectedClaim = latestRejected(claims, g.person_id)
        const note = unpaid.length ? combinedPaymentNote(unpaid[0].house_no, g.payer_kind, unpaid) : ''
        const remindHref = isAdmin && due > 0
          ? reminderUrl(
              phones[g.person_id],
              reminderMessage({
                firstName: g.full_name.split(' ')[0],
                houseNo: g.years[0]?.house_no ?? '',
                due,
                appUrl: window.location.origin,
              }),
              isMobileDevice(navigator.userAgent, navigator.maxTouchPoints),
            )
          : null
        return (
          <section key={g.person_id} className="fee-card">
            <div className="fee-person">
              <strong>{g.full_name}</strong>
              <span className="tag">{g.payer_kind === 'T' ? 'Tenant' : 'Owner'}</span>
              {remindHref && (
                <a className="wa-btn remind-btn press" href={remindHref} target="_blank" rel="noopener noreferrer"
                  aria-label={`Remind ${g.full_name} on WhatsApp`}>
                  <WhatsAppIcon size={16} color="currentColor" /> Remind
                </a>
              )}
            </div>
            <ClaimStatus pending={pendingClaims} rejected={rejectedClaim} personName={g.full_name} houseNo={g.years[0]?.house_no ?? houseNo} />
            {(canPay || rejectedClaim) && (() => {
              const retry = !!rejectedClaim && pendingClaims.length === 0
              const claimBlock = (
                <div className="claim-block">
                  <p className="muted claim-advice">
                    Paid? Tap 'I've paid'. We confirm within {CONFIRM_WITHIN_DAYS} days. Please also send your UPI receipt to the RWA committee on WhatsApp {committeeWhatsappDisplay()}.
                  </p>
                  {claiming !== g.person_id && (
                    <button className={retry ? 'btn-icon press claim-btn' : 'secondary press claim-btn'} onClick={() => setClaiming(g.person_id)}>
                      <Icon name="check" size={16} /> {retry ? 'Send details again' : "I've paid"}
                    </button>
                  )}
                  {claiming === g.person_id && (
                    <ClaimPaid personId={g.person_id} claimable={claimable}
                      onDone={() => { setClaiming(null); reloadClaims() }} onCancel={() => setClaiming(null)} />
                  )}
                </div>
              )
              const pay = canPay && (
                <PayQr amount={claimable} note={note} vpa={vpa} payee={payee} uri={upiUri({ vpa, payee, amount: claimable, note })}>
                  {!retry && claimBlock}
                </PayQr>
              )
              return retry
                ? <>{claimBlock}{pay && <details className="pay-again"><summary>Pay again</summary>{pay}</details>}</>
                : pay
            })()}
            {isAdmin && (
              <div className="admin-pay">
                {due > 0 && recording !== g.person_id && (
                  <button className="secondary press" onClick={() => setRecording(g.person_id)}>
                    <Icon name="indian-rupee" size={16} /> Record payment
                  </button>
                )}
                {recording === g.person_id && (
                  <RecordPayment personId={g.person_id} due={due} onDone={refresh} onCancel={() => setRecording(null)} />
                )}
                <details>
                  <summary>Recorded payments</summary>
                  <PaymentHistory personId={g.person_id} version={version} onChanged={refresh} />
                </details>
              </div>
            )}
            {g.years.map((r) => (
              <div key={keyOf(r)} className="fee-item">
                <div className="fee-row">
                  <div className="fee-main">
                    <span className="fee-year">
                      <Icon name="calendar" size={18} /> {fyLabel(r.year)}
                      {r.fee_type === 'membership' && <span className="tag">Life membership</span>}
                    </span>
                    {r.paid && paidDetail(r) && (
                      <small className="muted fee-receipt"><Icon name="receipt" size={14} /> {paidDetail(r)}</small>
                    )}
                  </div>
                  {r.paid
                    ? <span className="paid"><Icon name="circle-check" size={18} /> Paid Rs {r.amount}</span>
                    : <span className="unpaid"><Icon name="clock" size={18} /> To Pay Rs {dueAmount(r)}</span>}
                </div>
              </div>
            ))}
          </section>
        )
      })}
    </div>
  )
}
