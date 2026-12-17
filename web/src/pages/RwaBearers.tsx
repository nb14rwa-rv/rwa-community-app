import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import StateMessage from '../components/StateMessage'
import { useRwaRows } from '../lib/useRwaRows'
import { telHref } from '../lib/memberFormat'
import { normalizeMobile } from '../lib/phone'
import { validateBearer } from '../lib/rwa'

type Row = { id: string; name: string; designation: string; phone: string | null; sort_order: number }
const query = () => supabase.from('office_bearers').select('id,name,designation,phone,sort_order').order('sort_order').order('name')

export default function RwaBearers({ isAdmin }: { isAdmin: boolean }) {
  const { rows, error, reload } = useRwaRows<Row>(query)
  const [editing, setEditing] = useState<Row | 'new' | null>(null)
  const [f, setF] = useState({ name: '', designation: '', phone: '', sort: '0' })
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const open = (r: Row | 'new') => {
    setEditing(r); setFormError(null)
    setF(r === 'new' ? { name: '', designation: '', phone: '', sort: '0' } : { name: r.name, designation: r.designation, phone: r.phone ?? '', sort: String(r.sort_order) })
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    const problem = validateBearer(f)
    if (problem) { setFormError(problem); return }
    const row = { name: f.name.trim(), designation: f.designation.trim(), phone: f.phone.trim() === '' ? null : normalizeMobile(f.phone), sort_order: Number.parseInt(f.sort, 10) || 0 }
    setBusy(true); setFormError(null)
    const { error: err } = editing === 'new' || editing === null
      ? await supabase.from('office_bearers').insert(row)
      : await supabase.from('office_bearers').update(row).eq('id', editing.id)
    setBusy(false)
    if (err) { setFormError(err.message); return }
    setEditing(null); reload()
  }

  async function remove(r: Row) {
    if (!window.confirm(`Remove ${r.name} (${r.designation}) from the list?`)) return
    const { error: err } = await supabase.from('office_bearers').delete().eq('id', r.id)
    if (err) setFormError(err.message); else reload()
  }

  return (
    <section className="card surface">
      <h2>Office bearers</h2>
      {error && <StateMessage kind="error" message={error} onRetry={reload} />}
      {rows && rows.length === 0 && !error && <StateMessage kind="empty" message="No office bearers listed yet." />}
      <ul className="plain">
        {(rows ?? []).map((r) => (
          <li key={r.id}>
            <strong>{r.name}</strong> · {r.designation}
            {r.phone && <div><a className="phone-link" href={telHref(r.phone)}><Icon name="phone" size={16} />{r.phone}</a></div>}
            {isAdmin && (
              <div className="row">
                <button className="secondary press" onClick={() => open(r)}>Edit</button>
                <button className="secondary press" onClick={() => remove(r)}>Delete</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {isAdmin && editing === null && <button className="btn-icon press" onClick={() => open('new')}>Add an office bearer</button>}
      {isAdmin && editing !== null && (
        <form className="record-form surface" onSubmit={save}>
          <label>Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="off" required /></label>
          <label>Designation<input value={f.designation} onChange={(e) => setF({ ...f, designation: e.target.value })} autoComplete="off" required /></label>
          <label>Mobile (optional)<input inputMode="tel" maxLength={16} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="10-digit mobile number" /></label>
          <label>Order in the list (smaller comes first)<input inputMode="numeric" value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value.replace(/[^\d-]/g, '') })} /></label>
          {formError && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{formError}</span></p>}
          <div className="row form-actions">
            <button className="btn-icon press" type="submit" disabled={busy}><Icon name="check" size={18} />{busy ? 'Saving…' : 'Save'}</button>
            <button className="secondary press" type="button" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </form>
      )}
      {isAdmin && editing === null && formError && <p className="error form-error" role="alert"><span>{formError}</span></p>}
    </section>
  )
}
