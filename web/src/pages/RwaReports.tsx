import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import StateMessage from '../components/StateMessage'
import { useRwaRows } from '../lib/useRwaRows'
import { fyLabel } from '../lib/fees'
import { reportKind, reportMime, reportPath, validateReportFile } from '../lib/rwa'
import './rwa.css'

type Row = { id: string; fy_year: number; title: string; storage_path: string }
const BUCKET = 'audit-reports'
const query = () => supabase.from('audit_reports').select('id,fy_year,title,storage_path').order('fy_year', { ascending: false }).order('created_at', { ascending: false })

function currentFyStart(): number {
  const d = new Date()
  return d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1
}

export default function RwaReports({ isAdmin }: { isAdmin: boolean }) {
  const { rows, error, reload } = useRwaRows<Row>(query)
  const [adding, setAdding] = useState(false)
  const [year, setYear] = useState(String(currentFyStart() - 1))
  const [title, setTitle] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  // The window opens synchronously so a phone's pop-up blocker allows it; the signed link is put in once it arrives.
  async function openFile(r: Row, download: boolean) {
    setMessage(null)
    const w = window.open('', '_blank')
    const { data, error: err } = await supabase.storage.from(BUCKET).createSignedUrl(r.storage_path, 60, download ? { download: true } : undefined)
    if (err || !data) {
      w?.close()
      setMessage(typeof navigator !== 'undefined' && !navigator.onLine ? 'Needs a connection to open the file.' : 'Could not open the file. Try again.')
      return
    }
    if (w) w.location.href = data.signedUrl
    else window.location.href = data.signedUrl
  }

  async function upload(e: FormEvent) {
    e.preventDefault()
    const fy = Number.parseInt(year, 10)
    if (!Number.isInteger(fy) || fy < 2000 || fy > 2100) { setMessage('Enter the year the financial year starts, for example 2025.'); return }
    if (!file) { setMessage('Choose a PDF, Word or Excel file.'); return }
    const problem = validateReportFile(file)
    if (problem) { setMessage(problem); return }
    setBusy(true); setMessage(null)
    const path = reportPath(fy, Date.now(), file.name)
    const up = await supabase.storage.from(BUCKET).upload(path, file, { contentType: reportMime(file.name) ?? undefined })
    if (up.error) { setBusy(false); setMessage(up.error.message); return }
    const ins = await supabase.from('audit_reports').insert({ fy_year: fy, title: title.trim() || `Audit report ${fyLabel(fy)}`, storage_path: path })
    if (ins.error) {
      await supabase.storage.from(BUCKET).remove([path])
      setBusy(false); setMessage(ins.error.message)
      return
    }
    setBusy(false); setAdding(false); setFile(null); setTitle(''); reload()
  }

  async function remove(r: Row) {
    if (!window.confirm(`Delete "${r.title}"?`)) return
    setMessage(null)
    const del = await supabase.from('audit_reports').delete().eq('id', r.id)
    if (del.error) { setMessage(del.error.message); return }
    await supabase.storage.from(BUCKET).remove([r.storage_path])
    reload()
  }

  return (
    <section className="card surface">
      <h2>Audit reports</h2>
      {error && <StateMessage kind="error" message={error} onRetry={reload} />}
      {rows && rows.length === 0 && !error && <StateMessage kind="empty" message="No audit reports uploaded yet." />}
      <ul className="rwa-list">
        {(rows ?? []).map((r) => (
          <li key={r.id} className="rwa-item">
            <div className="rwa-meta">
              <strong>{r.title}</strong>
              <span className="tag">{reportKind(r.storage_path) ?? 'File'}</span>
            </div>
            <div className="muted">Financial year {fyLabel(r.fy_year)}</div>
            <div className="rwa-actions">
              <button className="secondary press btn-icon" onClick={() => openFile(r, false)}><Icon name="external-link" size={16} />View</button>
              <button className="secondary press" onClick={() => openFile(r, true)}>Download</button>
              {isAdmin && <button className="secondary press" onClick={() => remove(r)}>Delete</button>}
            </div>
          </li>
        ))}
      </ul>
      {message && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{message}</span></p>}
      {isAdmin && !adding && <button className="btn-icon press rwa-add" onClick={() => { setAdding(true); setMessage(null) }}>Upload an audit report</button>}
      {isAdmin && adding && (
        <form className="record-form add-family-form surface" onSubmit={upload}>
          <h3>Upload an audit report</h3>
          <label>Financial year starts in (2025 means 2025-26)<input inputMode="numeric" maxLength={4} value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, ''))} /></label>
          <label>Name (optional, for example Balance sheet)<input value={title} onChange={(e) => setTitle(e.target.value)} autoComplete="off" placeholder={`Audit report ${fyLabel(Number.parseInt(year, 10) || currentFyStart() - 1)}`} /></label>
          <label>File: PDF, Word or Excel (up to 5 MB)<input type="file" accept=".pdf,.doc,.docx,.xls,.xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
          <div className="row form-actions">
            <button className="btn-icon press" type="submit" disabled={busy}><Icon name="check" size={18} />{busy ? 'Uploading…' : 'Upload'}</button>
            <button className="secondary press" type="button" disabled={busy} onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  )
}
