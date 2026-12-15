import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import type { Member } from '../lib/households'

const REL = ['Father', 'Husband', 'Mother', 'Other']

/** Edit or remove one person on a door. The server decides who may: a resident can't remove a member, a payer or the head. */
export default function MemberActions({ member, onChanged }: { member: Member; onChanged: () => void }) {
  const [mode, setMode] = useState<'idle' | 'edit' | 'remove'>('idle')
  const [f, setF] = useState({
    name: member.full_name, age: member.age == null ? '' : String(member.age), gender: member.gender ?? '',
    relType: member.relative_type ?? '', relName: member.relative_name ?? '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v })
  const close = () => { setMode('idle'); setError(null) }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (f.name.trim() === '') { setError('Enter a name.'); return }
    const age = f.age.trim() === '' ? null : Number(f.age)
    if (age !== null && (!Number.isInteger(age) || age < 0 || age > 130)) { setError('Age must be a whole number from 0 to 130.'); return }
    setBusy(true); setError(null)
    const { error: err } = await supabase.rpc('edit_household_member', {
      p_person_id: member.person_id, p_full_name: f.name, p_age: age, p_gender: f.gender || null,
      p_relative_type: f.relType || null, p_relative_name: f.relName.trim() || null,
    })
    setBusy(false)
    if (err) { setError(err.message); return }
    close(); onChanged()
  }

  async function remove() {
    setBusy(true); setError(null)
    const { error: err } = await supabase.rpc('remove_household_member', { p_person_id: member.person_id })
    setBusy(false)
    if (err) { setError(err.message); return }
    close(); onChanged()
  }

  if (mode === 'idle') {
    return (
      <div className="row member-actions">
        <button className="secondary press" onClick={() => setMode('edit')}>Edit</button>
        <button className="secondary press" onClick={() => setMode('remove')}>Remove</button>
      </div>
    )
  }
  if (mode === 'remove') {
    return (
      <div className="member-confirm" role="group" aria-label={`Remove ${member.full_name}`}>
        <p>Remove <strong>{member.full_name}</strong> from this door? Nothing is deleted. The committee can put them back.</p>
        {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
        <div className="row form-actions">
          <button className="btn-icon press" disabled={busy} onClick={remove}><Icon name="check" size={18} />{busy ? 'Removing…' : 'Yes, remove'}</button>
          <button className="secondary press" disabled={busy} onClick={close}>Cancel</button>
        </div>
      </div>
    )
  }
  const relOptions = f.relType && !REL.includes(f.relType) ? [...REL, f.relType] : REL
  return (
    <form className="record-form member-edit" onSubmit={save}>
      <label>Name<input value={f.name} onChange={(e) => set('name', e.target.value)} autoComplete="off" required /></label>
      <div className="form-pair">
        <label>Age<input inputMode="numeric" value={f.age} onChange={(e) => set('age', e.target.value)} /></label>
        <label>Gender
          <select value={f.gender} onChange={(e) => set('gender', e.target.value)}>
            <option value="">Not stated</option><option value="M">Male</option><option value="F">Female</option><option value="O">Other</option>
          </select>
        </label>
      </div>
      <label>Related through
        <select value={f.relType} onChange={(e) => set('relType', e.target.value)}>
          <option value="">Not stated</option>{relOptions.map((r) => <option key={r}>{r}</option>)}
        </select>
      </label>
      {f.relType && <label>That relative's name<input value={f.relName} onChange={(e) => set('relName', e.target.value)} autoComplete="off" /></label>}
      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
      <div className="row form-actions">
        <button className="btn-icon press" type="submit" disabled={busy}><Icon name="check" size={18} />{busy ? 'Saving…' : 'Save'}</button>
        <button className="secondary press" type="button" disabled={busy} onClick={close}>Cancel</button>
      </div>
    </form>
  )
}
