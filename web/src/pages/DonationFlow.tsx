import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import type { Member } from '../lib/households'
import DonationFormView from './DonationForm'
import './subscription.css'
import '../components/fab.css'

type Step =
  | { kind: 'donor' }
  | { kind: 'pick'; door: string; people: Member[] }
  | { kind: 'form'; door: string; personId: string | null; name: string }

/** Admin: who gave (a door and a person, or a typed name for someone outside), then the donation form. */
export default function DonationFlow({ eventId, onDone, onCancel }: {
  eventId?: string | null; onDone: (name: string, door: string) => void; onCancel: () => void
}) {
  const [step, setStep] = useState<Step>({ kind: 'donor' })
  const [door, setDoor] = useState('')
  const [donorName, setDonorName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // A door finds a person on the roll; no door means someone outside the colony, by name.
  async function next(e: FormEvent) {
    e.preventDefault()
    const no = door.trim()
    setError(null)
    if (!no) {
      if (!donorName.trim()) { setError('Enter a door number or the donor name.'); return }
      setStep({ kind: 'form', door: '', personId: null, name: donorName.trim() })
      return
    }
    setBusy(true)
    const { data, error: err } = await supabase.rpc('household_detail', { p_house_no: no })
    setBusy(false)
    if (err) { setError(err.message); return }
    const people = (data as Member[] | null) ?? []
    if (people.length === 0) { setError(`No people are listed at door ${no}. Check the number.`); return }
    setStep({ kind: 'pick', door: no, people })
  }

  if (step.kind === 'pick') return (
    <div className="record-form">
      <p className="muted">Door {step.door}. Who is donating?</p>
      {step.people.map((p) => (
        <button key={p.person_id} type="button" className="secondary press pay-pick"
          onClick={() => setStep({ kind: 'form', door: step.door, personId: p.person_id, name: p.full_name })}>
          <span>{p.full_name}</span>
        </button>
      ))}
      <button type="button" className="link press" onClick={() => setStep({ kind: 'donor' })}>Different door</button>
    </div>
  )

  if (step.kind === 'form') return (
    <>
      <p className="muted">Donation from {step.name}{step.door ? `, door ${step.door}` : ''}</p>
      <DonationFormView personId={step.personId} donorName={step.name} defaultEventId={eventId}
        onDone={() => onDone(step.name, step.door)} onCancel={() => setStep({ kind: 'donor' })} />
    </>
  )

  return (
    <form className="record-form" onSubmit={next}>
      <label>Door number (leave empty for someone outside the colony)
        <input value={door} onChange={(e) => setDoor(e.target.value)} autoComplete="off" autoCapitalize="characters" autoFocus />
      </label>
      {door.trim() === '' && (
        <label>Donor name
          <input value={donorName} onChange={(e) => setDonorName(e.target.value)} autoComplete="off" />
        </label>
      )}
      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
      <div className="row">
        <button className="btn-icon press" type="submit" disabled={busy}>
          <Icon name="search" size={18} />{busy ? 'Looking…' : 'Next'}
        </button>
        <button type="button" className="secondary press" onClick={onCancel} disabled={busy}>Back</button>
      </div>
    </form>
  )
}
