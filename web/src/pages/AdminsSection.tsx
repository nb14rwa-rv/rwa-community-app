import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import AdminSection from '../components/AdminSection'

type AdminRow = { user_id: string; email: string; display_name: string | null; is_super: boolean; granted_at: string }
type Person = { person_id: string; full_name: string; house_no: string }

/** Everyone sees who the admins are. Only the super admin adds or ends admins (one step, no second approval). */
export default function AdminsSection({ isSuper }: { isSuper: boolean }) {
  const [rows, setRows] = useState<AdminRow[] | null>(null)
  const [people, setPeople] = useState<Person[]>([])
  const [personId, setPersonId] = useState('')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.rpc('admin_list')
    if (err) { setError(err.message); setRows([]); return }
    setError(null)
    setRows((data as AdminRow[] | null) ?? [])
    if (isSuper) {
      const { data: p } = await supabase.rpc('signed_in_people')
      setPeople((p as Person[] | null) ?? [])
    }
  }, [isSuper])
  useEffect(() => { load() }, [load])

  async function add(e: FormEvent) {
    e.preventDefault()
    if (!personId && !email.trim()) { setError('Pick a resident or enter a Google email.'); return }
    setBusy(true); setError(null); setMsg(null)
    const { error: err } = await supabase.rpc('grant_admin', { p_person_id: personId || null, p_email: personId ? null : email.trim() })
    setBusy(false)
    if (err) { setError(err.message); return }
    setMsg('Admin added.'); setPersonId(''); setEmail('')
    load()
  }

  async function end(a: AdminRow) {
    const who = a.display_name || a.email
    if (!window.confirm(`End admin access for ${who}? They become an ordinary member straight away.`)) return
    setBusy(true); setError(null); setMsg(null)
    const { error: err } = await supabase.rpc('end_admin', { p_user_id: a.user_id })
    setBusy(false)
    if (err) { setError(err.message); return }
    setMsg(`Ended admin access for ${who}.`)
    load()
  }

  return (
    <AdminSection icon="shield-check" title="Admins" count={rows?.length ?? 0} defaultOpen={false}>
      {msg && <p className="callout" role="status">{msg}</p>}
      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
      {(rows ?? []).map((a) => (
        <article key={a.user_id} className="queue-item">
          <div className="queue-head">
            <span className="queue-title">{a.display_name || a.email}</span>
            <span className={`pill ${a.is_super ? 'pill-info' : ''}`}><Icon name={a.is_super ? 'shield-check' : 'user'} size={14} />{a.is_super ? 'Super admin' : 'Admin'}</span>
          </div>
          <p className="queue-meta">
            {a.display_name && <span>{a.email}</span>}
            <span><Icon name="calendar" size={14} />Since {new Date(a.granted_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
          </p>
          {isSuper && !a.is_super && (
            <div className="queue-actions">
              <button type="button" className="quiet press" disabled={busy} onClick={() => end(a)}>End admin access</button>
            </div>
          )}
        </article>
      ))}
      {isSuper ? (
        <form onSubmit={add} className="queue-item">
          <strong>Add an admin</strong>
          <label>A resident who has signed in
            <select value={personId} onChange={(e) => { setPersonId(e.target.value); setError(null) }}>
              <option value="">Choose a person</option>
              {people.map((p) => <option key={p.person_id} value={p.person_id}>{p.house_no} · {p.full_name}</option>)}
            </select>
          </label>
          <label>Or their Google email
            <input type="email" value={email} disabled={!!personId} autoComplete="off" onChange={(e) => { setEmail(e.target.value); setError(null) }} placeholder="name@gmail.com" />
          </label>
          <p className="queue-note">They must have signed in to the app once. They get admin access straight away.</p>
          <div className="queue-actions">
            <button type="submit" className="btn-icon press" disabled={busy}><Icon name="check" size={18} />Add admin</button>
          </div>
        </form>
      ) : (
        <p className="queue-note">Only the super admin can add or end admins.</p>
      )}
    </AdminSection>
  )
}
