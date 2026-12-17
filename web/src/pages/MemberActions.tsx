import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import type { Member } from '../lib/households'
import ProfileFields from './ProfileFields'
import { cleanAge, normalizeMobile } from '../lib/phone'
import { saveProfile, toForm, type Profile, type ProfileForm } from '../lib/memberProfile'

const REL = ['Father', 'Husband', 'Mother', 'Other']

/** Edit or remove one person on a door. The server decides who may: a resident can't remove a member, a payer or the head. */
export default function MemberActions({ member, profile, houseNo, isAdmin = false, onChanged }: { member: Member; profile?: Profile; houseNo: string; isAdmin?: boolean; onChanged: () => void }) {
  const [mode, setMode] = useState<'idle' | 'edit' | 'remove'>('idle')
  const [f, setF] = useState({
    name: member.full_name, age: member.age == null ? '' : String(member.age), gender: member.gender ?? '',
    relType: member.relative_type ?? '', relName: member.relative_name ?? '',
  })
  const [pf, setPf] = useState<ProfileForm>(toForm(profile))
  const [phone, setPhone] = useState('')
  const mobile = phone.trim() === '' ? null : normalizeMobile(phone)
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v })
  const close = () => { setMode('idle'); setError(null) }

  async function makeHead() {
    if (!window.confirm(`Make ${member.full_name} the head of family for door ${houseNo}? Their first name and surname initial show in the public door lookup.`)) return
    setBusy(true); setError(null)
    const { error: err } = await supabase.rpc('set_household_head', { p_house_no: houseNo, p_person_id: member.person_id })
    setBusy(false)
    if (err) setError(err.message); else onChanged()
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (f.name.trim() === '') { setError('Enter a name.'); return }
    const age = f.age.trim() === '' ? null : Number(f.age)
    if (age !== null && (!Number.isInteger(age) || age < 0 || age > 130)) { setError('Age must be a whole number from 0 to 130.'); return }
    if (phone.trim() !== '' && mobile === null) { setError('Enter a 10-digit mobile number.'); return }
    setBusy(true); setError(null)
    const { error: err } = await supabase.rpc('edit_household_member', {
      p_person_id: member.person_id, p_full_name: f.name, p_age: age, p_gender: f.gender || null,
      p_relative_type: f.relType || null, p_relative_name: f.relName.trim() || null,
    })
    if (err) { setBusy(false); setError(err.message); return }
    if (mobile !== null) {
      const { error: perr2 } = await supabase.rpc('set_member_phone', { p_person_id: member.person_id, p_phone: mobile })
      if (perr2) { setBusy(false); setError(perr2.message); return }
    }
    const perr = await saveProfile(member.person_id, pf, age)
    setBusy(false)
    if (perr) { setError(`Details saved, but work and blood group were not: ${perr}`); onChanged(); return }
    close(); onChanged()
  }

  async function remove() {
    setBusy(true); setError(null)
    // A resident's removal is a request the committee approves; the person stays listed until then.
    const { error: err } = isAdmin
      ? await supabase.rpc('remove_household_member', { p_person_id: member.person_id })
      : await supabase.rpc('request_household_change', { p_house_no: houseNo, p_kind: 'remove', p_person_id: member.person_id })
    setBusy(false)
    if (err) { setError(err.message); return }
    setSent(!isAdmin)
    close(); onChanged()
  }

  if (mode === 'idle') {
    return (
      <div className="row member-actions">
        <button className="secondary press" onClick={() => setMode('edit')}>Edit</button>
        <button className="secondary press" onClick={() => setMode('remove')}>{isAdmin ? 'Remove' : 'Request removal'}</button>
        {isAdmin && !member.is_head && <button className="secondary press" disabled={busy} onClick={makeHead}>Mark as head of family</button>}
        {sent && <p className="muted" role="status"><Icon name="circle-check" size={14} /> Removal requested. The committee will review it.</p>}
        {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
      </div>
    )
  }
  if (mode === 'remove') {
    return (
      <div className="member-confirm" role="group" aria-label={`Remove ${member.full_name}`}>
        <p>{isAdmin ? <>Remove <strong>{member.full_name}</strong> from this door? Nothing is deleted. The committee can put them back.</> : <>Ask the committee to remove <strong>{member.full_name}</strong> from this door? They stay listed until the committee approves.</>}</p>
        {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
        <div className="row form-actions">
          <button className="btn-icon press" disabled={busy} onClick={remove}><Icon name="check" size={18} />{busy ? (isAdmin ? 'Removing…' : 'Sending…') : (isAdmin ? 'Yes, remove' : 'Yes, send request')}</button>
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
        <label>Age<input inputMode="numeric" pattern="[0-9]*" maxLength={3} value={f.age} onChange={(e) => set('age', cleanAge(e.target.value))} /></label>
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
      <label>Mobile
        <input inputMode="tel" maxLength={16} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={(member.phones ?? []).find((p) => p.trim() !== '') ?? 'Add a mobile number'} autoComplete="off" />
      </label>
      <ProfileFields value={pf} onChange={setPf} age={f.age.trim() === '' || Number.isNaN(Number(f.age)) ? null : Number(f.age)} />
      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
      <div className="row form-actions">
        <button className="btn-icon press" type="submit" disabled={busy}><Icon name="check" size={18} />{busy ? 'Saving…' : 'Save'}</button>
        <button className="secondary press" type="button" disabled={busy} onClick={close}>Cancel</button>
      </div>
    </form>
  )
}
