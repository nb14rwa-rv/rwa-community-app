import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import { PAY_MODE_LABEL, type PayMode } from '../lib/fees'
import { PURPOSE_MAX, validateDonation, type DonationForm } from '../lib/donations'
import MobileField from '../components/MobileField'
import { useMobileInput } from '../lib/useMemberPhone'
import { resolvePhoneEntry } from '../lib/mobileField'
import { phoneNote } from '../lib/memberPhone'
import './funds.css'

const today = () => new Date().toISOString().slice(0, 10)

/** Admin form: record one donation. A resident is given by personId; someone outside the roll by donorName. The server re-checks every rule. */
export default function DonationFormView({ personId, donorName, defaultEventId, onDone, onCancel }: {
  personId: string | null; donorName: string; defaultEventId?: string | null; onDone: () => void; onCancel: () => void
}) {
  const [f, setF] = useState<DonationForm>({ donorName, amount: '', mode: 'upi', paidOn: today(), reference: '', receiptNo: '', receivedBy: '', purpose: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const phone = useMobileInput(personId)
  const [events, setEvents] = useState<{ id: string; title: string }[]>([])
  const [eventId, setEventId] = useState(defaultEventId ?? '')
  useEffect(() => {
    let cancelled = false
    // Prefill "Received by" with the signed-in admin's name; anything already typed wins.
    supabase.auth.getUser().then(async ({ data: u }) => {
      if (!u.user) return
      const { data } = await supabase.from('people').select('full_name').eq('user_id', u.user.id).limit(1)
      const name = (data as { full_name: string }[] | null)?.[0]?.full_name
      if (!cancelled && name) setF((cur) => (cur.receivedBy ? cur : { ...cur, receivedBy: name }))
    })
    supabase.from('events').select('id,title').is('funds_closed_on', null).order('starts_on', { ascending: false })
      .then(({ data }) => { if (!cancelled) setEvents((data as { id: string; title: string }[] | null) ?? []) })
    return () => { cancelled = true }
  }, [])
  const set = (k: keyof DonationForm, v: string) => setF({ ...f, [k]: v })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const problem = validateDonation(f, personId !== null, today())
    if (problem) { setError(problem); return }
    setBusy(true); setError(null)
    const entry = resolvePhoneEntry(phone.info, phone.mobile)
    const { error: err } = await supabase.rpc('record_donation', {
      p_person_id: personId,
      p_donor_name: personId ? null : f.donorName.trim(),
      p_amount: Number(f.amount),
      p_method: f.mode,
      p_paid_on: f.paidOn,
      p_reference: f.mode === 'cash' ? null : f.reference.trim(),
      p_receipt_no: f.mode === 'cash' ? f.receiptNo.trim() : null,
      p_received_by: f.mode === 'cash' ? f.receivedBy.trim() : null,
      p_purpose: f.purpose.trim() || null,
      p_event_id: eventId || null,
    })
    if (err) { setBusy(false); setError(err.message); return }
    const phoneProblem = personId ? await phoneNote(personId, entry) : null
    setBusy(false)
    if (phoneProblem) { setNote(phoneProblem); return }
    onDone()
  }

  return (
    <form className="record-form" onSubmit={submit}>
      <label>Amount (Rs)
        <input inputMode="numeric" value={f.amount} onChange={(e) => set('amount', e.target.value)} autoFocus />
      </label>
      <div className="mode-pick" role="group" aria-label="Paid by">
        {(['cash', 'upi', 'bank_transfer'] as PayMode[]).map((m) => (
          <button key={m} type="button" className="fund-chip press" aria-pressed={f.mode === m} onClick={() => set('mode', m)}>{PAY_MODE_LABEL[m]}</button>
        ))}
      </div>
      <label>Donation date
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
      {events.length > 0 && (
        <label>For an event (optional)
          <select value={eventId} onChange={(e) => setEventId(e.target.value)}>
            <option value="">General funds, no event</option>
            {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.title}</option>)}
          </select>
        </label>
      )}
      <details className="more">
        <summary>More (purpose, mobile)</summary>
        <label>Purpose (optional)
          <input value={f.purpose} maxLength={PURPOSE_MAX} onChange={(e) => set('purpose', e.target.value)} />
        </label>
        <MobileField info={phone.info} value={phone.mobile} onChange={phone.setMobile} />
      </details>
      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
      <div className="row">
        <button className="btn-icon press" type="submit" disabled={busy || note !== null}><Icon name="check" size={18} />{busy ? 'Saving…' : 'Save donation'}</button>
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
