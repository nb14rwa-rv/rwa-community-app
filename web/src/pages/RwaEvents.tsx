import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import StateMessage from '../components/StateMessage'
import { useRwaRows } from '../lib/useRwaRows'
import { formatDate } from '../lib/fees'
import { upcomingEvents, validateEvent } from '../lib/rwa'

type Row = { id: string; title: string; starts_on: string; place: string | null; note: string | null }
const query = () => supabase.from('events').select('id,title,starts_on,place,note')

function today(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export default function RwaEvents({ isAdmin }: { isAdmin: boolean }) {
  const { rows, error, reload } = useRwaRows<Row>(query)
  const [editing, setEditing] = useState<Row | 'new' | null>(null)
  const [f, setF] = useState({ title: '', startsOn: '', place: '', note: '' })
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const shown = upcomingEvents(rows ?? [], today())

  const open = (r: Row | 'new') => {
    setEditing(r); setFormError(null)
    setF(r === 'new' ? { title: '', startsOn: '', place: '', note: '' } : { title: r.title, startsOn: r.starts_on, place: r.place ?? '', note: r.note ?? '' })
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    const problem = validateEvent(f)
    if (problem) { setFormError(problem); return }
    const row = { title: f.title.trim(), starts_on: f.startsOn, place: f.place.trim() || null, note: f.note.trim() || null }
    setBusy(true); setFormError(null)
    const { error: err } = editing === 'new' || editing === null
      ? await supabase.from('events').insert(row)
      : await supabase.from('events').update(row).eq('id', editing.id)
    setBusy(false)
    if (err) { setFormError(err.message); return }
    setEditing(null); reload()
  }

  async function remove(r: Row) {
    if (!window.confirm(`Delete the event "${r.title}"?`)) return
    const { error: err } = await supabase.from('events').delete().eq('id', r.id)
    if (err) setFormError(err.message); else reload()
  }

  return (
    <section className="card surface">
      <h2>Upcoming events</h2>
      {error && <StateMessage kind="error" message={error} onRetry={reload} />}
      {rows && shown.length === 0 && !error && <StateMessage kind="empty" message="No upcoming events." />}
      <ul className="plain">
        {shown.map((r) => (
          <li key={r.id}>
            <strong>{r.title}</strong>
            <div className="muted"><Icon name="calendar" size={14} /> {formatDate(r.starts_on)}{r.place ? ` · ${r.place}` : ''}</div>
            {r.note && <p>{r.note}</p>}
            {isAdmin && (
              <div className="row">
                <button className="secondary press" onClick={() => open(r)}>Edit</button>
                <button className="secondary press" onClick={() => remove(r)}>Delete</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {isAdmin && editing === null && <button className="btn-icon press" onClick={() => open('new')}>Add an event</button>}
      {isAdmin && editing !== null && (
        <form className="record-form surface" onSubmit={save}>
          <label>Title<input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} autoComplete="off" required /></label>
          <label>Date<input type="date" value={f.startsOn} onChange={(e) => setF({ ...f, startsOn: e.target.value })} required /></label>
          <label>Place (optional)<input value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} autoComplete="off" /></label>
          <label>Note (optional)<textarea value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} rows={3} /></label>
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
