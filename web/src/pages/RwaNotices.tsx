import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import ImageField, { RwaImage } from '../components/ImageField'
import StateMessage from '../components/StateMessage'
import { useRwaRows } from '../lib/useRwaRows'
import { sortNotices } from '../lib/rwa'
import { applyImageChange, cleanupAfterSave, removeImage, type ImageChange } from '../lib/rwaImages'
import './rwa.css'

type Row = { id: string; title: string; body: string; pinned: boolean; created_at: string; image_path: string | null }
const query = () => supabase.from('notices').select('id,title,body,pinned,created_at,image_path').limit(100)
const NO_CHANGE: ImageChange = { file: null, remove: false }

export default function RwaNotices({ isAdmin }: { isAdmin: boolean }) {
  const { rows, error, reload } = useRwaRows<Row>(query)
  const [editing, setEditing] = useState<Row | 'new' | null>(null)
  const [f, setF] = useState({ title: '', body: '', pinned: false })
  const [img, setImg] = useState<ImageChange>(NO_CHANGE)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const current = editing && editing !== 'new' ? editing : null

  const open = (r: Row | 'new') => {
    setEditing(r); setFormError(null); setImg(NO_CHANGE)
    setF(r === 'new' ? { title: '', body: '', pinned: false } : { title: r.title, body: r.body, pinned: r.pinned })
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (f.title.trim() === '') { setFormError('Enter a title.'); return }
    if (f.body.trim() === '') { setFormError('Enter the notice text.'); return }
    setBusy(true); setFormError(null)
    const pic = await applyImageChange('notices', current?.image_path ?? null, img)
    if (pic.error) { setBusy(false); setFormError(pic.error); return }
    const row = { title: f.title.trim(), body: f.body.trim(), pinned: f.pinned, image_path: pic.path }
    let err: { message: string } | null
    if (current) {
      err = (await supabase.from('notices').update(row).eq('id', current.id)).error
    } else {
      const { data } = await supabase.auth.getUser()
      err = (await supabase.from('notices').insert({ ...row, created_by: data.user?.id ?? null })).error
    }
    setBusy(false)
    if (err) { if (pic.path !== (current?.image_path ?? null)) await removeImage(pic.path); setFormError(err.message); return }
    await cleanupAfterSave(current?.image_path ?? null, pic.path)
    setEditing(null); reload()
  }

  async function remove(r: Row) {
    if (!window.confirm(`Delete the notice "${r.title}"?`)) return
    const { error: err } = await supabase.from('notices').delete().eq('id', r.id)
    if (err) { setFormError(err.message); return }
    await removeImage(r.image_path)
    reload()
  }

  return (
    <section className="card surface">
      <h2>Notices and circulars</h2>
      {error && <StateMessage kind="error" message={error} onRetry={reload} />}
      {rows && rows.length === 0 && !error && <StateMessage kind="empty" message="No notices yet." />}
      <ul className="rwa-list">
        {sortNotices(rows ?? []).map((n) => (
          <li key={n.id} className={`rwa-item${n.pinned ? ' pinned' : ''}`}>
            <RwaImage path={n.image_path} alt={n.title} className="rwa-cover" />
            <h3 className="rwa-meta">{n.pinned && <><Icon name="pin" size={18} /><span className="visually-hidden">Pinned: </span></>}{n.title}</h3>
            <p>{n.body}</p>
            <small className="muted">{new Date(n.created_at).toLocaleDateString('en-IN')}</small>
            {isAdmin && (
              <div className="rwa-actions">
                <button className="secondary press" onClick={() => open(n)}>Edit</button>
                <button className="secondary press" onClick={() => remove(n)}>Delete</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {isAdmin && editing === null && <button className="btn-icon press rwa-add" onClick={() => open('new')}>Add a notice</button>}
      {isAdmin && editing === null && formError && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{formError}</span></p>}
      {isAdmin && editing !== null && (
        <form className="record-form add-family-form surface" onSubmit={save}>
          <h3>{current ? 'Edit notice' : 'Add a notice'}</h3>
          <label>Title<input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} autoComplete="off" required /></label>
          <label>Notice<textarea value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} rows={5} required /></label>
          <label className="check"><input type="checkbox" checked={f.pinned} onChange={(e) => setF({ ...f, pinned: e.target.checked })} /> Pin to the top</label>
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
