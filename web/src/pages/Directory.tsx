import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import StateMessage from '../components/StateMessage'
import Services from './Services'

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

export default function Directory({ isAdmin, houses = [] }: { isAdmin: boolean; houses?: string[] }) {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'services' ? 'services' : 'people'
  const selectTab = (t: 'people' | 'services') => {
    const next = new URLSearchParams(params)
    if (t === 'services') next.set('tab', 'services'); else next.delete('tab')
    setParams(next, { replace: true })
  }
  return (
    <section>
      <h2>Directory</h2>
      <div className="seg glass" role="tablist" style={{ '--seg-i': tab === 'services' ? 1 : 0 } as CSSProperties}>
        <span className="seg-indicator" aria-hidden="true" />
        <button role="tab" className="seg-tab" id="tab-people" aria-selected={tab === 'people'} aria-controls="panel-dir" onClick={() => selectTab('people')}>People</button>
        <button role="tab" className="seg-tab" id="tab-services" aria-selected={tab === 'services'} aria-controls="panel-dir" onClick={() => selectTab('services')}>Services</button>
      </div>
      <div role="tabpanel" id="panel-dir" aria-labelledby={`tab-${tab}`}>
        {tab === 'services' ? <Services isAdmin={isAdmin} defaultDoor={houses[0] ?? ''} /> : <PeopleDirectory isAdmin={isAdmin} />}
      </div>
    </section>
  )
}

function PeopleDirectory({ isAdmin }: { isAdmin: boolean }) {
  const [rows, setRows] = useState<Row[]>([])
  const [q, setQ] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // Keep the search bar directly under the sticky header.
  useEffect(() => {
    const header = document.querySelector('header')
    if (!header) return
    const set = () => document.documentElement.style.setProperty('--header-h', `${header.offsetHeight}px`)
    set()
    const ro = new ResizeObserver(set)
    ro.observe(header)
    return () => ro.disconnect()
  }, [])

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
    <>
      {isAdmin && loaded && !error && rows.length > 0 && (
        <p className="muted">
          {rows.length} people on the roll, {unclaimed} not yet claimed. Only admins see unclaimed people; residents see
          confirmed people only.
        </p>
      )}
      <div className="search-bar">
        <Icon name="search" size={20} className="search-icon" />
        <input
          ref={inputRef}
          type="search"
          inputMode="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by house number or name"
          aria-label="Search the directory by house number or name"
          autoComplete="off"
        />
        <button
          type="button"
          className={q ? 'search-clear show' : 'search-clear'}
          aria-label="Clear search"
          tabIndex={q ? 0 : -1}
          disabled={!q}
          aria-hidden={q ? undefined : true}
          onClick={() => { setQ(''); inputRef.current?.focus() }}
        >
          <Icon name="x" size={18} />
        </button>
      </div>
      {error && <StateMessage kind="error" message={`Could not load the directory: ${error}`} />}
      {loaded && !error && rows.length === 0 && (
        <StateMessage kind="empty" message="No residents are listed yet. Residents appear here once their house claim has been approved." />
      )}
      {loaded && !error && rows.length > 0 && shown.length === 0 && <StateMessage kind="nomatch" message="No match." />}
      <ul className="dir-list">
        {shown.map((r, i) => (
          <li
            key={i}
            className={i < 12 ? 'dir-row surface rise' : 'dir-row surface'}
            style={i < 12 ? ({ '--i': i } as CSSProperties) : undefined}
          >
            <span className="door-tile" aria-label={`Door ${r.house_no}`}><strong className="house-no" data-long={r.house_no.length > 5 ? '' : undefined}>{r.house_no}</strong></span>
            <span className="dir-body">
              <span className="dir-name"><Icon name="user" size={16} />{r.full_name}</span>
              {r.phone && <span className="dir-phone"><Icon name="phone" size={16} /><a className="phone-link" href={`tel:${r.phone}`}>{r.phone}</a></span>}
              {isAdmin && !r.claimed && <span className="tag">not claimed</span>}
            </span>
          </li>
        ))}
      </ul>
    </>
  )
}
