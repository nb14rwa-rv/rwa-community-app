import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'

/** Admin: pick someone already on this door who is not yet registered and register them as an owner or tenant member. */
export default function RegisterPayer({ candidates, onDone }: { candidates: { person_id: string; full_name: string }[]; onDone: () => void }) {
  const [open, setOpen] = useState(false)
  const [person, setPerson] = useState('')
  const [role, setRole] = useState<'owner' | 'tenant'>('owner')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (candidates.length === 0) return null

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!person) { setError('Choose who pays.'); return }
    setBusy(true); setError(null)
    const { error: err } = await supabase.rpc('admin_add_new_member', { p_person_id: person, p_role: role })
    setBusy(false)
    if (err) { setError(err.message); return }
    setOpen(false); setPerson(''); onDone()
  }

  if (!open) return <button className="secondary press add-family" onClick={() => setOpen(true)}><Icon name="indian-rupee" size={18} />Register an RWA member</button>
  return (
    <form className="record-form surface add-family-form" onSubmit={submit}>
      <h3>Register someone on this door as an RWA member</h3>
      <p className="muted">Usually one person pays for the whole family, so the rest are covered. People already registered are not listed.</p>
      <label>Person
        <select value={person} onChange={(e) => setPerson(e.target.value)} required>
          <option value="">Choose…</option>
          {candidates.map((c) => <option key={c.person_id} value={c.person_id}>{c.full_name}</option>)}
        </select>
      </label>
      <label>Pays as
        <select value={role} onChange={(e) => setRole(e.target.value as 'owner' | 'tenant')}>
          <option value="owner">Owner (membership fee + subscription)</option>
          <option value="tenant">Tenant (subscription only)</option>
        </select>
      </label>
      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
      <div className="row form-actions">
        <button className="btn-icon press" type="submit" disabled={busy}><Icon name="check" size={18} />{busy ? 'Registering…' : 'Register'}</button>
        <button className="secondary press" type="button" disabled={busy} onClick={() => { setOpen(false); setError(null) }}>Cancel</button>
      </div>
    </form>
  )
}
