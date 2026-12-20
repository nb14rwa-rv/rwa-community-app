import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import ImageField from '../components/ImageField'
import { validateEvent, type EventRow } from '../lib/rwa'
import { applyImageChange, cleanupAfterSave, removeImage, type ImageChange } from '../lib/rwaImages'
import './rwa.css'

const NO_CHANGE: ImageChange = { file: null, remove: false }

/** Admin form for one event: date, optional time and end date (the event leaves the feed after its end date), place, note, picture. */
export default function EventForm({ current, onDone, onCancel }: { current: EventRow | null; onDone: () => void; onCancel: () => void }) {
  const [f, setF] = useState({
    title: current?.title ?? '', startsOn: current?.starts_on ?? '', startsAt: (current?.starts_at ?? '').slice(0, 5),
    endsOn: current?.ends_on ?? '', place: current?.place ?? '', note: current?.note ?? '', showInFeed: current?.show_in_feed ?? true,
  })
  const [img, setImg] = useState<ImageChange>(NO_CHANGE)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  async function save(e: FormEvent) {
    e.preventDefault()
    const problem = validateEvent(f)
    if (problem) { setFormError(problem); return }
    setBusy(true); setFormError(null)
    const pic = await applyImageChange('events', current?.image_path ?? null, img)
    if (pic.error) { setBusy(false); setFormError(pic.error); return }
    const row = {
      title: f.title.trim(), starts_on: f.startsOn, starts_at: f.startsAt.trim() || null, ends_on: f.endsOn.trim() || null,
      place: f.place.trim() || null, note: f.note.trim() || null, image_path: pic.path, show_in_feed: f.showInFeed,
    }
    const { error: err } = current
      ? await supabase.from('events').update(row).eq('id', current.id)
      : await supabase.from('events').insert(row)
    setBusy(false)
    if (err) { if (pic.path !== (current?.image_path ?? null)) await removeImage(pic.path); setFormError(err.message); return }
    await cleanupAfterSave(current?.image_path ?? null, pic.path)
    onDone()
  }

  return (
    <form className="record-form add-family-form surface" onSubmit={save}>
      <h3>{current ? 'Edit event' : 'Add an event'}</h3>
      <label>Title<input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} autoComplete="off" required /></label>
      <label>Date<input type="date" value={f.startsOn} onChange={(e) => setF({ ...f, startsOn: e.target.value })} required /></label>
      <label>Time (optional)<input type="time" value={f.startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })} /></label>
      <label>Last day (optional)
        <input type="date" min={f.startsOn || undefined} value={f.endsOn} onChange={(e) => setF({ ...f, endsOn: e.target.value })} />
        <small className="muted">The event leaves the feed after this day. Left empty, it leaves after its date.</small>
      </label>
      <label>Place (optional)<input value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} autoComplete="off" /></label>
      <label>Note (optional)<textarea value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} rows={3} /></label>
      <label className="check"><input type="checkbox" checked={f.showInFeed} onChange={(e) => setF({ ...f, showInFeed: e.target.checked })} /> Show in Updates
        <small className="muted">Untick for an event that only holds donations and expenses, for example when a notice already announces it. It still appears in Event funds.</small>
      </label>
      <ImageField current={current?.image_path ?? null} change={img} onChange={setImg} onError={setFormError} />
      {formError && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{formError}</span></p>}
      <div className="row form-actions">
        <button className="btn-icon press" type="submit" disabled={busy}><Icon name="check" size={18} />{busy ? 'Saving…' : 'Save'}</button>
        <button className="secondary press" type="button" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}
