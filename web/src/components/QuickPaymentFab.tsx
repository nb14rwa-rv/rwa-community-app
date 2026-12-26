import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from './Icon'
import BottomSheet from './BottomSheet'
import RecordPayment from '../pages/RecordPayment'
import DonationFlow from '../pages/DonationFlow'
import { payersWithDues, type FeeRow } from '../lib/fees'
import './fab.css'

type Payer = ReturnType<typeof payersWithDues>[number]
type Step =
  | { kind: 'choose' }
  | { kind: 'door' }
  | { kind: 'pick'; door: string; payers: Payer[] }
  | { kind: 'form'; door: string; payer: Payer }
  | { kind: 'donor' }
  | { kind: 'done'; door: string; name: string; donation?: boolean }

/** Admin-only floating button: record a payment or a donation from any page. Door number, then person, then the form. */
export default function QuickPaymentFab() {
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState<Step>({ kind: 'choose' })
  const [door, setDoor] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const close = () => { setOpen(false); setStep({ kind: 'choose' }); setDoor(''); setError(null) }
  const again = () => { setStep({ kind: 'choose' }); setDoor(''); setError(null) }

  async function lookup(e: React.FormEvent) {
    e.preventDefault()
    const no = door.trim()
    if (!no) { setError('Type a door number.'); return }
    setBusy(true); setError(null)
    const { data, error: err } = await supabase.rpc('household_fees', { p_house_no: no })
    setBusy(false)
    if (err) { setError(err.message); return }
    const rows = (data as FeeRow[] | null) ?? []
    const payers = payersWithDues(rows)
    if (payers.length === 0) {
      setError(rows.length === 0 ? `No fee records for door ${no}. Check the number.` : `Nothing is due at door ${no}.`)
      return
    }
    setStep({ kind: 'pick', door: no, payers })
  }

  return (
    <>
      <button type="button" className="pay-fab press" onClick={() => setOpen(true)} aria-label="Record money received">
        <Icon name="indian-rupee" size={28} />
      </button>
      <BottomSheet open={open} title="Record money received" onClose={close}>
        <div className="pay-sheet">
        {step.kind === 'choose' && (
          <div className="record-form">
            <p className="muted">What is it for?</p>
            <button type="button" className="btn-icon press" onClick={() => setStep({ kind: 'door' })}>
              <Icon name="indian-rupee" size={18} />Subscription or membership fee
            </button>
            <button type="button" className="secondary press" onClick={() => setStep({ kind: 'donor' })}>
              <Icon name="star" size={18} />Donation
            </button>
          </div>
        )}
        {step.kind === 'donor' && (
          <DonationFlow onCancel={again} onDone={(name, at) => setStep({ kind: 'done', door: at, name, donation: true })} />
        )}
        {step.kind === 'door' && (
          <form className="record-form" onSubmit={lookup}>
            <label>Door number
              <input value={door} onChange={(e) => setDoor(e.target.value)} autoComplete="off" autoCapitalize="characters" autoFocus />
            </label>
            {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
            <button className="btn-icon press" type="submit" disabled={busy}>
              <Icon name="search" size={18} />{busy ? 'Looking…' : 'Find who owes'}
            </button>
          </form>
        )}
        {step.kind === 'pick' && (
          <div className="record-form">
            <p className="muted">Door {step.door}. Who is paying?</p>
            {step.payers.map((p) => (
              <button key={p.person_id} type="button" className="secondary press pay-pick"
                onClick={() => setStep({ kind: 'form', door: step.door, payer: p })}>
                <span>{p.full_name} <span className="tag">{p.payer_kind === 'T' ? 'Tenant' : 'Owner'}</span></span>
                <strong>Rs {p.due}</strong>
              </button>
            ))}
            <button type="button" className="link press" onClick={() => { setStep({ kind: 'door' }); setDoor(''); setError(null) }}>Different door</button>
          </div>
        )}
        {step.kind === 'form' && (
          <>
            <p className="muted">Door {step.door}, {step.payer.full_name}</p>
            <RecordPayment personId={step.payer.person_id} due={step.payer.due}
              onDone={() => setStep({ kind: 'done', door: step.door, name: step.payer.full_name })} onCancel={again} />
          </>
        )}
        {step.kind === 'done' && (
          <div className="record-form" role="status">
            <p><Icon name="circle-check" size={20} /> {step.donation ? `Donation saved for ${step.name}${step.door ? `, door ${step.door}` : ''}.` : `Saved for ${step.name}, door ${step.door}.`}</p>
            <button type="button" className="btn-icon press" onClick={again}><Icon name="indian-rupee" size={18} />Record another</button>
            <button type="button" className="secondary press" onClick={close}>Done</button>
          </div>
        )}
        </div>
      </BottomSheet>
    </>
  )
}
