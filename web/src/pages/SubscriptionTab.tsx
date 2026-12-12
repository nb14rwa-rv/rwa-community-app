import { useState } from 'react'
import './subscription.css'
import PayQr from './PayQr'
import RecordPayment from './RecordPayment'
import PaymentHistory from './PaymentHistory'
import { Icon } from '../components/Icon'
import type { HouseholdFees } from '../lib/useHouseholdFees'
import {
  dueAmount, formatDate, fyLabel, groupByPerson, paidDetail, outstandingTotal, upiUri,
  personOutstanding, combinedPaymentNote, reminderMessage, reminderUrl, isMobileDevice,
} from '../lib/fees'

type Props = {
  fees: HouseholdFees
  /** Admins only: shows the Remind button. */
  isAdmin?: boolean
  /** First phone per person_id, used to open the right chat. Optional; without it the admin picks the chat. */
  phones?: Record<string, string>
}

export default function SubscriptionTab({ fees, isAdmin = false, phones = {} }: Props) {
  const { status, rows, recordedUntil, error, retry } = fees
  const [open, setOpen] = useState<string | null>(null)
  const [recording, setRecording] = useState<string | null>(null)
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
        <p className="fee-total"><strong>Outstanding: Rs {outstandingTotal(rows)}</strong></p>
      </section>
      {recordedUntil && <p className="muted">Payments recorded up to {formatDate(recordedUntil)}</p>}
      {!vpa && <p className="muted">Online payment isn't set up yet. Ask the committee.</p>}

      {groups.map((g) => {
        const unpaid = g.years.filter((r) => !r.paid && dueAmount(r) > 0)
        const due = personOutstanding(g.years)
        const canPay = due > 0 && vpa !== ''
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
              isMobileDevice(navigator.userAgent),
            )
          : null
        return (
          <section key={g.person_id} className="fee-card">
            <div className="fee-person">
              <strong>{g.full_name}</strong>
              <span className="tag">{g.payer_kind === 'T' ? 'Tenant' : 'Owner'}</span>
              {remindHref && (
                <a className="remind-btn" href={remindHref} target="_blank" rel="noopener noreferrer"
                  aria-label={`Remind ${g.full_name} on WhatsApp`}>
                  <Icon name="message-circle" size={16} /> Remind
                </a>
              )}
            </div>
            {canPay && (
              <button
                className="pay-btn pay-person"
                aria-label={`Pay Rs ${due} for ${g.full_name}`}
                aria-expanded={open === g.person_id}
                onClick={() => setOpen(open === g.person_id ? null : g.person_id)}
              >
                <Icon name="qr-code" size={18} /> Pay {due}
              </button>
            )}
            {canPay && open === g.person_id && (
              <PayQr amount={due} note={note} uri={upiUri({ vpa, payee, amount: due, note })} />
            )}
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
