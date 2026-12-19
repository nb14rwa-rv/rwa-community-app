import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import { validateClaim } from '../lib/claims'
import MobileField from '../components/MobileField'
import { useMobileInput } from '../lib/useMemberPhone'
import { resolvePhoneEntry } from '../lib/mobileField'
import { phoneNote } from '../lib/memberPhone'

const today = () => new Date().toISOString().slice(0, 10)

/** Resident form: tell the committee a UPI payment was made. The server re-checks every rule. */
export default function ClaimPaid({ personId, claimable, onDone, onCancel }: {
  personId: string; claimable: number; onDone: () => void; onCancel: () => void
}) {
  const [f, setF] = useState({ amount: String(claimable), reference: '', paidOn: today() })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const phone = useMobileInput(personId)
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const problem = validateClaim(f, claimable, today())
    if (problem) { setError(problem); return }
    setBusy(true); setError(null)
    const entry = resolvePhoneEntry(phone.info, phone.mobile)
    const { error: err } = await supabase.rpc('submit_payment_claim', {
      p_person_id: personId,
      p_amount: Number(f.amount),
      p_upi_ref: f.reference.trim(),
      p_paid_on: f.paidOn,
    })
    if (err) { setBusy(false); setError(err.message); return }
    const phoneProblem = await phoneNote(personId, entry)
    setBusy(false)
    if (phoneProblem) { setNote(phoneProblem); return }
    onDone()
  }

  return (
    <form className="record-form claim-form" onSubmit={submit}>
      <label>Amount paid (Rs)
        <input inputMode="numeric" value={f.amount} onChange={(e) => set('amount', e.target.value)} />
      </label>
      <label>Transaction reference
        <input value={f.reference} autoComplete="off" onChange={(e) => set('reference', e.target.value)} />
        <small className="muted">Shown in your UPI app as UPI Ref, UTR or Transaction ID.</small>
      </label>
      <label>Payment date
        <input type="date" max={today()} value={f.paidOn} onChange={(e) => set('paidOn', e.target.value)} />
      </label>
      <MobileField info={phone.info} value={phone.mobile} onChange={phone.setMobile} />
      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
      <div className="row">
        <button className="btn-icon press" type="submit" disabled={busy || note !== null}><Icon name="check" size={18} />{busy ? 'Sending…' : 'Send to committee'}</button>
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
