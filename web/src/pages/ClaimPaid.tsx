import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import { validateClaim } from '../lib/claims'

const today = () => new Date().toISOString().slice(0, 10)

/** Resident form: tell the committee a UPI payment was made. The server re-checks every rule. */
export default function ClaimPaid({ personId, claimable, onDone, onCancel }: {
  personId: string; claimable: number; onDone: () => void; onCancel: () => void
}) {
  const [f, setF] = useState({ amount: String(claimable), reference: '', paidOn: today() })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const problem = validateClaim(f, claimable, today())
    if (problem) { setError(problem); return }
    setBusy(true); setError(null)
    const { error: err } = await supabase.rpc('submit_payment_claim', {
      p_person_id: personId,
      p_amount: Number(f.amount),
      p_upi_ref: f.reference.trim(),
      p_paid_on: f.paidOn,
    })
    setBusy(false)
    if (err) { setError(err.message); return }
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
      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
      <div className="row">
        <button className="btn-icon press" type="submit" disabled={busy}><Icon name="check" size={18} />{busy ? 'Sending…' : 'Send to committee'}</button>
        <button className="secondary press" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  )
}
