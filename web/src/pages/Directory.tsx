import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'

type Row = { house_no: string; full_name: string; phone: string | null; claimed: boolean }

const byHouse = (a: Row, b: Row) =>
  a.house_no.localeCompare(b.house_no, undefined, { numeric: true }) || a.full_name.localeCompare(b.full_name)

// Admins see everyone on the imported roll and which people have not been claimed yet.
// Residents only see confirmed people, through the directory() function: name, house and opted-in phone.
async function load(isAdmin: boolean): Promise<{ rows: Row[]; error: string | null }> {
  if (isAdmin) {
    const { data, error } = await supabase
      .from('people')
      .select('house_no,full_name,phone,show_phone,confirmed')
      .not('house_no', 'is', null)
      .limit(5000)
    if (error) return { rows: [], error: error.message }
    const rows = (data ?? []).map((p) => ({
      house_no: p.house_no as string,
      full_name: p.full_name as string,
      phone: p.show_phone ? (p.phone as string | null) : null,
      claimed: Boolean(p.confirmed),
    }))
    return { rows: rows.sort(byHouse), error: null }
  }
  const { data, error } = await supabase.rpc('directory')
  if (error) return { rows: [], error: error.message }
  const rows = ((data as Omit<Row, 'claimed'>[] | null) ?? []).map((r) => ({ ...r, claimed: true }))
  return { rows, error: null }
}

export default function Directory({ isAdmin }: { isAdmin: boolean }) {
  const [rows, setRows] = useState<Row[]>([])
  const [q, setQ] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    load(isAdmin).then((r) => {
      setRows(r.rows)
      setError(r.error)
      setLoaded(true)
    })
  }, [isAdmin])

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    return s ? rows.filter((r) => r.house_no.toLowerCase().includes(s) || r.full_name.toLowerCase().includes(s)) : rows
  }, [rows, q])
  const unclaimed = rows.filter((r) => !r.claimed).length

  return (
    <section className="card">
      <h2>Directory</h2>
      {isAdmin && loaded && !error && rows.length > 0 && (
        <p className="muted">
          {rows.length} people on the roll, {unclaimed} not yet claimed. Only admins see unclaimed people; residents see
          confirmed people only.
        </p>
      )}
      <input placeholder="Search by house number or name" value={q} onChange={(e) => setQ(e.target.value)} />
      {error && <p className="error">Could not load the directory: {error}</p>}
      {loaded && !error && rows.length === 0 && (
        <p className="muted">No residents are listed yet. Residents appear here once their house claim has been approved.</p>
      )}
      {loaded && !error && rows.length > 0 && shown.length === 0 && <p className="muted">No match.</p>}
      <ul className="plain">
        {shown.map((r, i) => (
          <li key={i}>
            <strong>{r.house_no}</strong> · {r.full_name}
            {r.phone && <> · <a href={`tel:${r.phone}`}>{r.phone}</a></>}
            {isAdmin && !r.claimed && <span className="tag">not claimed</span>}
          </li>
        ))}
      </ul>
    </section>
  )
}
