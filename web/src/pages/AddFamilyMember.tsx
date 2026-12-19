import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import ProfileFields from './ProfileFields'
import { normalizeMobile } from '../lib/phone'
import DobField from '../components/DobField'
import { EMPTY_DOB, ageFromDob, dobFromInput, type DobInput } from '../lib/dob'
import { EMPTY_PROFILE, profileTouched, saveProfile, type ProfileForm } from '../lib/memberProfile'

const EMPTY = { name: '', gender: '', relType: '', relName: '', phone: '', rwa: '' }

/**
 * One button under the family list: add a person to this door. A resident of the door or an admin may add.
 * Admins can also register the new person as an RWA member (owner or tenant) in the same step.
 */
export default function AddFamilyMember({ houseNo, isAdmin, onAdded }: { houseNo: string; isAdmin: boolean; onAdded: () => void }) {
  const [open, setOpen] = useState(false)
  const [f, setF] = useState(EMPTY)
  const [dobIn, setDobIn] = useState<DobInput>(EMPTY_DOB)
  const [pf, setPf] = useState<ProfileForm>(EMPTY_PROFILE)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof EMPTY, v: string) => setF({ ...f, [k]: v })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (f.name.trim() === '') { setError('Enter a name.'); return }
    const d = dobFromInput(dobIn)
    if (d.error) { setError(d.error); return }
    const age = ageFromDob(d.dob)
    const mobile = f.phone.trim() === '' ? null : normalizeMobile(f.phone)
    if (f.phone.trim() !== '' && mobile === null) { setError('Enter a 10-digit mobile number.'); return }
    setBusy(true); setError(null)
    if (!isAdmin) {
      // A resident's add is a request the committee approves; nobody is created until then.
      const { error: rerr } = await supabase.rpc('request_household_change', {
        p_house_no: houseNo, p_kind: 'add', p_full_name: f.name, p_dob: d.dob, p_dob_estimated: d.estimated, p_gender: f.gender || null,
        p_relative_type: f.relType || null, p_relative_name: f.relName.trim() || null, p_phone: mobile,
      })
      setBusy(false)
      if (rerr) { setError(rerr.message); return }
      setF(EMPTY); setDobIn(EMPTY_DOB); setOpen(false); onAdded()
      setNote('Request sent. The committee will review it and the person appears here once approved.')
      return
    }
    const { data: newId, error: err } = await supabase.rpc('add_household_member', {
      p_house_no: houseNo,
      p_full_name: f.name,
      p_dob: d.dob,
      p_dob_estimated: d.estimated,
      p_gender: f.gender || null,
      p_relative_type: f.relType || null,
      p_relative_name: f.relName.trim() || null,
      p_phone: mobile,
      p_rwa_role: isAdmin && f.rwa ? f.rwa : null,
    })
    if (err) { setBusy(false); setError(err.message); return }
    const perr = profileTouched(pf) ? await saveProfile(newId as string, pf, age) : null
    setBusy(false)
    setF(EMPTY); setDobIn(EMPTY_DOB); setPf(EMPTY_PROFILE); setOpen(false); onAdded()
    setNote(perr ? `The person was added, but the work and blood group details were not saved: ${perr}. Open Edit on their card to try again.` : null)
  }

  if (!open) {
    return (
      <>
        {note && (isAdmin
          ? <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{note}</span></p>
          : <p className="muted" role="status"><Icon name="circle-check" size={14} /> {note}</p>)}
        <button className="btn-icon press add-family" onClick={() => { setNote(null); setOpen(true) }}><Icon name="users" size={18} />{isAdmin ? 'Add a family member' : 'Request to add a family member'}</button>
      </>
    )
  }
  return (
    <form className="record-form surface add-family-form" onSubmit={submit}>
      <h3>{isAdmin ? `Add a family member to door ${houseNo}` : `Request to add a family member to door ${houseNo}`}</h3>
      {!isAdmin && <p className="muted">The committee approves new family members. Work and blood group can be added with Edit once they appear.</p>}
      <label>Name<input value={f.name} onChange={(e) => set('name', e.target.value)} autoComplete="off" required /></label>
      <div className="form-pair">
        <DobField value={dobIn} onChange={setDobIn} />
        <label>Gender
          <select value={f.gender} onChange={(e) => set('gender', e.target.value)}>
            <option value="">Not stated</option><option value="M">Male</option><option value="F">Female</option><option value="O">Other</option>
          </select>
        </label>
      </div>
      <label>Related through
        <select value={f.relType} onChange={(e) => set('relType', e.target.value)}>
          <option value="">Not stated</option><option>Father</option><option>Husband</option><option>Mother</option><option>Other</option>
        </select>
      </label>
      {f.relType && <label>That relative's name<input value={f.relName} onChange={(e) => set('relName', e.target.value)} autoComplete="off" /></label>}
      <label>Mobile (optional, shared with this household only)<input inputMode="tel" maxLength={16} value={f.phone} onChange={(e) => set('phone', e.target.value)} placeholder="10-digit mobile number" /></label>
      {isAdmin && <ProfileFields value={pf} onChange={setPf} age={ageFromDob(dobFromInput(dobIn).dob)} />}
      {isAdmin && (
        <label>Pays the RWA fees for this door?
          <select value={f.rwa} onChange={(e) => set('rwa', e.target.value)}>
            <option value="">No, another family member pays</option>
            <option value="owner">Yes, as owner (membership fee + subscription)</option>
            <option value="tenant">Yes, as tenant (subscription only)</option>
          </select>
        </label>
      )}
      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
      <div className="row form-actions">
        <button className="btn-icon press" type="submit" disabled={busy}><Icon name="check" size={18} />{busy ? (isAdmin ? 'Adding…' : 'Sending…') : (isAdmin ? 'Add' : 'Send request')}</button>
        <button className="secondary press" type="button" disabled={busy} onClick={() => { setOpen(false); setError(null) }}>Cancel</button>
      </div>
    </form>
  )
}
