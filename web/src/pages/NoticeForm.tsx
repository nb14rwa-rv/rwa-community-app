import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import ImageField from '../components/ImageField'
import type { NoticeRow } from '../lib/rwa'
import { applyImageChange, cleanupAfterSave, removeImage, type ImageChange } from '../lib/rwaImages'
import './rwa.css'

const NO_CHANGE: ImageChange = { file: null, remove: false }

/** Admin form for one notice or circular: title, text, optional pin and picture. */
export default function NoticeForm({ current, onDone, onCancel }: { current: NoticeRow | null; onDone: () => void; onCancel: () => void }) {
  const [f, setF] = useState({ title: current?.title ?? '', body: current?.body ?? '', pinned: current?.pinned ?? false })
  const [img, setImg] = useState<ImageChange>(NO_CHANGE)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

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
    onDone()
  }

  return (
    <form className="record-form add-family-form surface" onSubmit={save}>
      <h3>{current ? 'Edit notice' : 'Add a notice'}</h3>
      <label>Title<input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} autoComplete="off" required /></label>
      <label>Notice<textarea value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} rows={5} required /></label>
      <label className="check"><input type="checkbox" checked={f.pinned} onChange={(e) => setF({ ...f, pinned: e.target.checked })} /> Pin to the top</label>
      <ImageField current={current?.image_path ?? null} change={img} onChange={setImg} onError={setFormError} />
      {formError && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{formError}</span></p>}
      <div className="row form-actions">
        <button className="btn-icon press" type="submit" disabled={busy}><Icon name="check" size={18} />{busy ? 'Saving…' : 'Save'}</button>
        <button className="secondary press" type="button" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}
