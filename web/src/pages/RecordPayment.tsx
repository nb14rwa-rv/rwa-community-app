import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import MobileField from '../components/MobileField'
import { useMobileInput } from '../lib/useMemberPhone'
import { resolvePhoneEntry } from '../lib/mobileField'
import { phoneNote } from '../lib/memberPhone'
import { PAY_MODE_LABEL, validatePayment, type PayMode } from '../lib/fees'

const today = () => new Date().toISOString().slice(0, 10)

/** Admin form: record one payment for a person. The server re-checks every rule and allocates oldest year first. */
export default function RecordPayment({ personId, due, onDone, onCancel }: {
  personId: string; due: number; onDone: () => void; onCancel: () => void
}) {
  const [f, setF] = useState({ amount: String(due), mode: 'upi' as PayMode, paidOn: today(), reference: '', receiptNo: '', receivedBy: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const phone = useMobileInput(personId)
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const problem = validatePayment(f, due, today())
    if (problem) { setError(problem); return }
    setBusy(true); setError(null)
    const entry = resolvePhoneEntry(phone.info, phone.mobile)
    const { error: err } = await supabase.rpc('record_payment', {
      p_person_id: personId,
      p_amount: Number(f.amount),
      p_method: f.mode,
      p_paid_on: f.paidOn,
      p_reference: f.mode === 'cash' ? null : f.reference.trim(),
      p_receipt_no: f.mode === 'cash' ? f.receiptNo.trim() : null,
      p_received_by: f.mode === 'cash' ? f.receivedBy.trim() : null,
    })
    if (err) { setBusy(false); setError(err.message); return }
    const phoneProblem = await phoneNote(personId, entry)
    setBusy(false)
    if (phoneProblem) { setNote(phoneProblem); return }
    onDone()
  }

  return (
    <form className="record-form" onSubmit={submit}>
      <label>Amount (Rs)
        <input inputMode="numeric" value={f.amount} onChange={(e) => set('amount', e.target.value)} />
      </label>
      <label>Mode of payment
        <select value={f.mode} onChange={(e) => set('mode', e.target.value)}>
          {(Object.keys(PAY_MODE_LABEL) as PayMode[]).map((m) => <option key={m} value={m}>{PAY_MODE_LABEL[m]}</option>)}
        </select>
      </label>
      <label>Payment date
        <input type="date" max={today()} value={f.paidOn} onChange={(e) => set('paidOn', e.target.value)} />
      </label>
      {f.mode === 'cash' ? (
        <>
          <label>Paper receipt number
            <input value={f.receiptNo} onChange={(e) => set('receiptNo', e.target.value)} />
          </label>
          <label>Received by
            <input value={f.receivedBy} onChange={(e) => set('receivedBy', e.target.value)} />
          </label>
        </>
      ) : (
        <label>Bank reference (UTR)
          <input value={f.reference} onChange={(e) => set('reference', e.target.value)} />
        </label>
      )}
      <MobileField info={phone.info} value={phone.mobile} onChange={phone.setMobile} />
      <p className="muted">Goes to the oldest year that is still to pay first. Dues: Rs {due}.</p>
      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
      <div className="row">
        <button className="btn-icon press" type="submit" disabled={busy || note !== null}><Icon name="check" size={18} />{busy ? 'Saving…' : 'Save payment'}</button>
        <button className="secondary press" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
      {note && (
        <div role="status">
          <p className="muted"><Icon name="triangle-alert" size={16} /> Saved. {note}</p>
          <button className="btn-icon press" type="button" onClick={onDone}><Icon name="check" size={18} />Continue</button>
        </div>
      )}
    </form>
  )
}
