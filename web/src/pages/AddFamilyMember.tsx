import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'

const EMPTY = { name: '', age: '', gender: '', relType: '', relName: '', phone: '', rwa: '' }

/**
 * One button under the family list: add a person to this door. A resident of the door or an admin may add.
 * Admins can also register the new person as an RWA member (owner or tenant) in the same step.
 */
export default function AddFamilyMember({ houseNo, isAdmin, onAdded }: { houseNo: string; isAdmin: boolean; onAdded: () => void }) {
  const [open, setOpen] = useState(false)
  const [f, setF] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof EMPTY, v: string) => setF({ ...f, [k]: v })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (f.name.trim() === '') { setError('Enter a name.'); return }
    const age = f.age.trim() === '' ? null : Number(f.age)
    if (age !== null && (!Number.isInteger(age) || age < 0 || age > 130)) { setError('Age must be a whole number from 0 to 130.'); return }
    setBusy(true); setError(null)
    const { error: err } = await supabase.rpc('add_household_member', {
      p_house_no: houseNo,
      p_full_name: f.name,
      p_age: age,
      p_gender: f.gender || null,
      p_relative_type: f.relType || null,
      p_relative_name: f.relName.trim() || null,
      p_phone: f.phone.trim() || null,
      p_rwa_role: isAdmin && f.rwa ? f.rwa : null,
    })
    setBusy(false)
    if (err) { setError(err.message); return }
    setF(EMPTY); setOpen(false); onAdded()
  }

  if (!open) {
    return <button className="btn-icon press add-family" onClick={() => setOpen(true)}><Icon name="users" size={18} />Add a family member</button>
  }
  return (
    <form className="record-form surface add-family-form" onSubmit={submit}>
      <h3>Add a family member to door {houseNo}</h3>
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
          <option value="">Not stated</option><option>Father</option><option>Husband</option><option>Mother</option><option>Other</option>
        </select>
      </label>
      {f.relType && <label>That relative's name<input value={f.relName} onChange={(e) => set('relName', e.target.value)} autoComplete="off" /></label>}
      <label>Mobile (optional, shared with this household only)<input inputMode="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} /></label>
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
        <button className="btn-icon press" type="submit" disabled={busy}><Icon name="check" size={18} />{busy ? 'Adding…' : 'Add'}</button>
        <button className="secondary press" type="button" disabled={busy} onClick={() => { setOpen(false); setError(null) }}>Cancel</button>
      </div>
    </form>
  )
}
