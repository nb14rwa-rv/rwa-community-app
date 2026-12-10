import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'

type Row = { house_no: string; full_name: string; phone: string | null }

export default function Directory() {
  const [rows, setRows] = useState<Row[]>([])
  const [q, setQ] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    supabase.rpc('directory').then(({ data, error }) => {
      if (error) setError(error.message)
      else setRows((data as Row[]) ?? [])
      setLoaded(true)
    })
  }, [])
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    return s ? rows.filter((r) => r.house_no.toLowerCase().includes(s) || r.full_name.toLowerCase().includes(s)) : rows
  }, [rows, q])
  return (
    <section className="card">
      <h2>Directory</h2>
      <input placeholder="Search by house number or name" value={q} onChange={(e) => setQ(e.target.value)} />
      {error && <p className="error">Could not load the directory: {error}</p>}
      {loaded && !error && rows.length === 0 && (
        <p className="muted">No residents are listed yet. Residents appear here once their house claim has been approved.</p>
      )}
      {loaded && !error && rows.length > 0 && shown.length === 0 && <p className="muted">No match.</p>}
      <ul className="plain">
        {shown.map((r, i) => (
          <li key={i}><strong>{r.house_no}</strong> · {r.full_name}{r.phone && <> · <a href={`tel:${r.phone}`}>{r.phone}</a></>}</li>
        ))}
      </ul>
    </section>
  )
}
