import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import StateMessage from '../components/StateMessage'
import { useRwaRows } from '../lib/useRwaRows'
import { fyLabel } from '../lib/fees'
import { reportPath, validateReportFile } from '../lib/rwa'

type Row = { id: string; fy_year: number; title: string; storage_path: string }
const BUCKET = 'audit-reports'
const query = () => supabase.from('audit_reports').select('id,fy_year,title,storage_path').order('fy_year', { ascending: false })

function currentFyStart(): number {
  const d = new Date()
  return d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1
}

export default function RwaReports({ isAdmin }: { isAdmin: boolean }) {
  const { rows, error, reload } = useRwaRows<Row>(query)
  const [adding, setAdding] = useState(false)
  const [year, setYear] = useState(String(currentFyStart() - 1))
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
      setMessage(typeof navigator !== 'undefined' && !navigator.onLine ? 'Needs a connection to open the report.' : 'Could not open the report. Try again.')
      return
    }
    if (w) w.location.href = data.signedUrl
    else window.location.href = data.signedUrl
  }

  async function upload(e: FormEvent) {
    e.preventDefault()
    const fy = Number.parseInt(year, 10)
    if (!Number.isInteger(fy) || fy < 2000 || fy > 2100) { setMessage('Enter the year the financial year starts, for example 2025.'); return }
    if (!file) { setMessage('Choose a PDF file.'); return }
    const problem = validateReportFile(file)
    if (problem) { setMessage(problem); return }
    setBusy(true); setMessage(null)
    const path = reportPath(fy, Date.now())
    const up = await supabase.storage.from(BUCKET).upload(path, file, { contentType: 'application/pdf' })
    if (up.error) { setBusy(false); setMessage(up.error.message); return }
    const ins = await supabase.from('audit_reports').insert({ fy_year: fy, title: `Audit report ${fyLabel(fy)}`, storage_path: path })
    if (ins.error) {
      await supabase.storage.from(BUCKET).remove([path])
      setBusy(false)
      setMessage(ins.error.code === '23505' ? 'A report for this year already exists. Delete it first.' : ins.error.message)
      return
    }
    setBusy(false); setAdding(false); setFile(null); reload()
  }

  async function remove(r: Row) {
    if (!window.confirm(`Delete the audit report for ${fyLabel(r.fy_year)}?`)) return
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
      <ul className="plain">
        {(rows ?? []).map((r) => (
          <li key={r.id}>
            <strong>{fyLabel(r.fy_year)}</strong>
            <div className="row">
              <button className="secondary press btn-icon" onClick={() => openFile(r, false)}><Icon name="external-link" size={16} />View</button>
              <button className="secondary press" onClick={() => openFile(r, true)}>Download</button>
              {isAdmin && <button className="secondary press" onClick={() => remove(r)}>Delete</button>}
            </div>
          </li>
        ))}
      </ul>
      {message && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{message}</span></p>}
      {isAdmin && !adding && <button className="btn-icon press" onClick={() => { setAdding(true); setMessage(null) }}>Upload an audit report</button>}
      {isAdmin && adding && (
        <form className="record-form surface" onSubmit={upload}>
          <label>Financial year starts in (2025 means 2025-26)<input inputMode="numeric" maxLength={4} value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, ''))} /></label>
          <label>PDF file (up to 5 MB)<input type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
          <div className="row form-actions">
            <button className="btn-icon press" type="submit" disabled={busy}><Icon name="check" size={18} />{busy ? 'Uploading…' : 'Upload'}</button>
            <button className="secondary press" type="button" disabled={busy} onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  )
}
