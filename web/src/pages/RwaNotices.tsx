import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import StateMessage from '../components/StateMessage'
import { useRwaRows } from '../lib/useRwaRows'
import { sortNotices } from '../lib/rwa'

type Row = { id: string; title: string; body: string; pinned: boolean; created_at: string }
const query = () => supabase.from('notices').select('id,title,body,pinned,created_at').limit(100)

export default function RwaNotices({ isAdmin }: { isAdmin: boolean }) {
  const { rows, error, reload } = useRwaRows<Row>(query)
  const [editing, setEditing] = useState<Row | 'new' | null>(null)
  const [f, setF] = useState({ title: '', body: '', pinned: false })
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const open = (r: Row | 'new') => {
    setEditing(r); setFormError(null)
    setF(r === 'new' ? { title: '', body: '', pinned: false } : { title: r.title, body: r.body, pinned: r.pinned })
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (f.title.trim() === '') { setFormError('Enter a title.'); return }
    if (f.body.trim() === '') { setFormError('Enter the notice text.'); return }
    setBusy(true); setFormError(null)
    const row = { title: f.title.trim(), body: f.body.trim(), pinned: f.pinned }
    let err: { message: string } | null
    if (editing === 'new' || editing === null) {
      const { data } = await supabase.auth.getUser()
      err = (await supabase.from('notices').insert({ ...row, created_by: data.user?.id ?? null })).error
    } else {
      err = (await supabase.from('notices').update(row).eq('id', editing.id)).error
    }
    setBusy(false)
    if (err) { setFormError(err.message); return }
    setEditing(null); reload()
  }

  async function remove(r: Row) {
    if (!window.confirm(`Delete the notice "${r.title}"?`)) return
    const { error: err } = await supabase.from('notices').delete().eq('id', r.id)
    if (err) setFormError(err.message); else reload()
  }

  return (
    <section className="card surface">
      <h2>Notices and circulars</h2>
      {error && <StateMessage kind="error" message={error} onRetry={reload} />}
      {rows && rows.length === 0 && !error && <StateMessage kind="empty" message="No notices yet." />}
      {sortNotices(rows ?? []).map((n) => (
        <article key={n.id} className={n.pinned ? 'notice pinned' : 'notice'}>
          <h3>{n.pinned && <><Icon name="pin" size={18} /><span className="visually-hidden">Pinned: </span></>}{n.title}</h3>
          <p>{n.body}</p>
          <small className="muted">{new Date(n.created_at).toLocaleDateString('en-IN')}</small>
          {isAdmin && (
            <div className="row">
              <button className="secondary press" onClick={() => open(n)}>Edit</button>
              <button className="secondary press" onClick={() => remove(n)}>Delete</button>
            </div>
          )}
        </article>
      ))}
      {isAdmin && editing === null && <button className="btn-icon press" onClick={() => open('new')}>Add a notice</button>}
      {isAdmin && editing !== null && (
        <form className="record-form surface" onSubmit={save}>
          <label>Title<input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} autoComplete="off" required /></label>
          <label>Notice<textarea value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} rows={5} required /></label>
          <label><input type="checkbox" checked={f.pinned} onChange={(e) => setF({ ...f, pinned: e.target.checked })} /> Pin to the top</label>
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
