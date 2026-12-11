import { useState } from 'react'
import './subscription.css'
import PayQr from './PayQr'
import { Icon } from '../components/Icon'
import type { HouseholdFees } from '../lib/useHouseholdFees'
import { dueAmount, formatDate, fyLabel, groupByPerson, paidDetail, outstandingTotal, paymentNote, upiUri } from '../lib/fees'

export default function SubscriptionTab({ fees }: { fees: HouseholdFees }) {
  const { status, rows, recordedUntil, error, retry } = fees
  const [open, setOpen] = useState<string | null>(null)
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

  return (
    <div className="subscription">
      <section className="glass-hero fee-hero">
        <Icon name="indian-rupee" size={28} className="icon-draw" />
        <p className="fee-total"><strong>Outstanding: Rs {outstandingTotal(rows)}</strong></p>
      </section>
      {recordedUntil && <p className="muted">Payments recorded up to {formatDate(recordedUntil)}</p>}
      {!vpa && <p className="muted">Online payment isn't set up yet. Ask the committee.</p>}

      {groups.map((g) => (
        <section key={g.person_id} className="fee-card">
          <div className="fee-person">
            <strong>{g.full_name}</strong>
            <span className="tag">{g.payer_kind === 'T' ? 'Tenant' : 'Owner'}</span>
          </div>
          {g.years.map((r) => {
            const due = dueAmount(r)
            const key = `${r.person_id}-${r.fee_type}-${r.year}`
            const canPay = !r.paid && due > 0 && vpa !== ''
            return (
              <div key={key}>
                <div className="fee-row">
                  <span className="fee-year"><Icon name="calendar" size={18} /> {fyLabel(r.year)}</span>
                  {r.paid
                    ? (
                      <span className="paid">
                        <Icon name="circle-check" size={18} className="icon-draw" /> Paid
                        {paidDetail(r) && <small className="muted"> <Icon name="receipt" size={14} /> {paidDetail(r)}</small>}
                      </span>
                    )
                    : <span className="unpaid"><Icon name="clock" size={18} /> Unpaid, Rs {due}</span>}
                  {canPay && (
                    <button
                      className="pay-btn"
                      aria-label={`Pay ${fyLabel(r.year)} for ${g.full_name}`}
                      aria-expanded={open === key}
                      onClick={() => setOpen(open === key ? null : key)}
                    >
                      <Icon name="qr-code" size={18} /> Pay
                    </button>
                  )}
                </div>
                {canPay && open === key && (
                  <PayQr
                    amount={due}
                    note={paymentNote(r.house_no, r.payer_kind ?? 'O', r.year)}
                    uri={upiUri({
                      vpa,
                      payee,
                      amount: due,
                      note: paymentNote(r.house_no, r.payer_kind ?? 'O', r.year),
                    })}
                  />
                )}
              </div>
            )
          })}
        </section>
      ))}
    </div>
  )
}
