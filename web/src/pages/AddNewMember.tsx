import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'

/** Admin: raise the charges for a new member (owner: membership + subscription, tenant: subscription). */
export default function AddNewMember({ personId, onDone }: { personId: string; onDone: () => void }) {
  const [open, setOpen] = useState(false)
  const [role, setRole] = useState<'owner' | 'tenant'>('owner')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function add() {
    setBusy(true); setError(null)
    const { error: err } = await supabase.rpc('admin_add_new_member', { p_person_id: personId, p_role: role })
    setBusy(false)
    if (err) { setError(err.message); return }
    setOpen(false); onDone()
  }

  if (!open) return <button className="secondary press" onClick={() => setOpen(true)}>Register as RWA member</button>
  return (
    <div className="record-form">
      <label>RWA member type
        <select value={role} onChange={(e) => setRole(e.target.value as 'owner' | 'tenant')}>
          <option value="owner">Owner (membership fee + subscription)</option>
          <option value="tenant">Tenant (subscription only)</option>
        </select>
      </label>
      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
      <div className="row">
        <button className="btn-icon press" disabled={busy} onClick={add}><Icon name="check" size={18} />{busy ? 'Adding…' : 'Add'}</button>
        <button className="secondary press" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  )
}
