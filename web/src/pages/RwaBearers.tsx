import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import ImageField, { RwaImage } from '../components/ImageField'
import StateMessage from '../components/StateMessage'
import { useRwaRows } from '../lib/useRwaRows'
import { telHref } from '../lib/memberFormat'
import { normalizeMobile } from '../lib/phone'
import { initials, validateBearer } from '../lib/rwa'
import { applyImageChange, cleanupAfterSave, removeImage, type ImageChange } from '../lib/rwaImages'
import './rwa.css'

type Row = { id: string; name: string; designation: string; phone: string | null; sort_order: number; image_path: string | null }
const query = () => supabase.from('office_bearers').select('id,name,designation,phone,sort_order,image_path').order('sort_order').order('name')
const NO_CHANGE: ImageChange = { file: null, remove: false }

export default function RwaBearers({ isAdmin }: { isAdmin: boolean }) {
  const { rows, error, reload } = useRwaRows<Row>(query)
  const [editing, setEditing] = useState<Row | 'new' | null>(null)
  const [f, setF] = useState({ name: '', designation: '', phone: '', sort: '0' })
  const [img, setImg] = useState<ImageChange>(NO_CHANGE)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const current = editing && editing !== 'new' ? editing : null

  const open = (r: Row | 'new') => {
    setEditing(r); setFormError(null); setImg(NO_CHANGE)
    setF(r === 'new' ? { name: '', designation: '', phone: '', sort: '0' } : { name: r.name, designation: r.designation, phone: r.phone ?? '', sort: String(r.sort_order) })
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    const problem = validateBearer(f)
    if (problem) { setFormError(problem); return }
    setBusy(true); setFormError(null)
    const pic = await applyImageChange('office-bearers', current?.image_path ?? null, img)
    if (pic.error) { setBusy(false); setFormError(pic.error); return }
    const row = { name: f.name.trim(), designation: f.designation.trim(), phone: f.phone.trim() === '' ? null : normalizeMobile(f.phone), sort_order: Number.parseInt(f.sort, 10) || 0, image_path: pic.path }
    const { error: err } = current
      ? await supabase.from('office_bearers').update(row).eq('id', current.id)
      : await supabase.from('office_bearers').insert(row)
    setBusy(false)
    if (err) { if (pic.path !== (current?.image_path ?? null)) await removeImage(pic.path); setFormError(err.message); return }
    await cleanupAfterSave(current?.image_path ?? null, pic.path)
    setEditing(null); reload()
  }

  async function remove(r: Row) {
    if (!window.confirm(`Remove ${r.name} (${r.designation}) from the list?`)) return
    const { error: err } = await supabase.from('office_bearers').delete().eq('id', r.id)
    if (err) { setFormError(err.message); return }
    await removeImage(r.image_path)
    reload()
  }

  return (
    <section className="card surface">
      <h2>Committee</h2>
      {error && <StateMessage kind="error" message={error} onRetry={reload} />}
      {rows && rows.length === 0 && !error && <StateMessage kind="empty" message="No committee members listed yet." />}
      <ul className="bearer-row">
        {(rows ?? []).map((r) => (
          <li key={r.id} className="bearer-card">
            <span className="bearer-photo" aria-hidden={r.image_path ? undefined : true}>
              <span className="bearer-initials">{initials(r.name)}</span>
              <RwaImage path={r.image_path} alt={r.name} className="bearer-img" />
            </span>
            <div className="bearer-text">
              <strong>{r.name}</strong>
              <span className="muted">{r.designation}</span>
              {r.phone && <span className="bearer-phone">{r.phone}</span>}
            </div>
            {r.phone && (
              <a className="bearer-call press" href={telHref(r.phone)} aria-label={`Call ${r.name}`}><Icon name="phone" size={20} /></a>
            )}
            {isAdmin && (
              <div className="rwa-actions">
                <button className="secondary press" onClick={() => open(r)}>Edit</button>
                <button className="secondary press" onClick={() => remove(r)}>Delete</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {isAdmin && editing === null && <button className="btn-icon press rwa-add" onClick={() => open('new')}>Add a committee member</button>}
      {isAdmin && editing === null && formError && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{formError}</span></p>}
      {isAdmin && editing !== null && (
        <form className="record-form add-family-form surface" onSubmit={save}>
          <h3>{current ? 'Edit committee member' : 'Add a committee member'}</h3>
          <label>Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="off" required /></label>
          <label>Designation<input value={f.designation} onChange={(e) => setF({ ...f, designation: e.target.value })} autoComplete="off" required /></label>
          <label>Mobile (optional)<input inputMode="tel" maxLength={16} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="10-digit mobile number" /></label>
          <label>Order in the list (smaller comes first)<input inputMode="numeric" value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value.replace(/[^\d-]/g, '') })} /></label>
          <ImageField current={current?.image_path ?? null} change={img} onChange={setImg} onError={setFormError} />
          {formError && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{formError}</span></p>}
          <div className="row form-actions">
            <button className="btn-icon press" type="submit" disabled={busy}><Icon name="check" size={18} />{busy ? 'Saving…' : 'Save'}</button>
            <button className="secondary press" type="button" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  )
}
