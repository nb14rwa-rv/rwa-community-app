import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'

/**
 * Admin: create a separate door next to this one, for a tenant or a flat (91A/1, 91A/A, 13/1A). It gets its own family,
 * fees and badge, and the owner's household cannot see it. The admin is taken to the new door to add the people.
 */
export default function AddDoor({ houseNo }: { houseNo: string }) {
  const nav = useNavigate()
  const [open, setOpen] = useState(false)
  const [no, setNo] = useState(`${houseNo}/`)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    const { data, error: err } = await supabase.rpc('add_door', { p_house_no: no, p_like_house_no: houseNo })
    setBusy(false)
    if (err) { setError(err.message); return }
    nav(`/door?no=${encodeURIComponent(String(data))}`)
  }

  if (!open) {
    return <button className="secondary press add-family" onClick={() => setOpen(true)}><Icon name="house" size={18} />Add a flat or tenant door</button>
  }
  return (
    <form className="record-form surface add-family-form" onSubmit={submit}>
      <h3>New door next to {houseNo}</h3>
      <p className="muted">Use this when a tenant or a flat has its own number, like {houseNo}/1 or {houseNo}/A. It becomes a separate door with its own family and fees, on the same plot and roads. You add the people on the next screen.</p>
      <label>Door number<input value={no} maxLength={16} autoCapitalize="characters" autoComplete="off" onChange={(e) => setNo(e.target.value)} required /></label>
      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
      <div className="row form-actions">
        <button className="btn-icon press" type="submit" disabled={busy}><Icon name="check" size={18} />{busy ? 'Creating…' : 'Create door'}</button>
        <button className="secondary press" type="button" disabled={busy} onClick={() => { setOpen(false); setError(null) }}>Cancel</button>
      </div>
    </form>
  )
}
