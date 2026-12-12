import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import StateMessage from '../components/StateMessage'
import PersonListings from './PersonListings'
import { CATEGORIES, callHref, categoryLabel, displayPhone, whatsappHref, type Service } from '../lib/services'

/** Services directory: who in the community does what, with a call button. Signed-in residents and admins only. */
export default function Services({ isAdmin }: { isAdmin: boolean }) {
  const [category, setCategory] = useState('')
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<Service[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [mine, setMine] = useState(false)

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.rpc('list_services', { p_category: category || null, p_q: q.trim() || null })
    if (err) { setError(err.message); setRows([]); return }
    setError(null)
    setRows((data as Service[] | null) ?? [])
  }, [category, q])

  useEffect(() => {
    const t = setTimeout(() => { load() }, 250)   // light debounce while typing
    return () => clearTimeout(t)
  }, [load])

  async function setHidden(s: Service, hidden: boolean) {
    const { error: err } = await supabase.rpc('set_listing_hidden', { p_id: s.id, p_hidden: hidden })
    if (err) setError(err.message); else load()
  }

  return (
    <div className="services">
      <div className="row">
        <select aria-label="Filter by what they do" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All services</option>
          {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </div>
      <div className="search-bar">
        <Icon name="search" size={20} className="search-icon" />
        <input type="search" inputMode="search" value={q} onChange={(e) => setQ(e.target.value)}
          placeholder="Search a service or a name" aria-label="Search services" autoComplete="off" />
      </div>

      <button className="secondary press" onClick={() => setMine(!mine)} aria-expanded={mine}>
        {mine ? 'Close my services' : 'List my services'}
      </button>
      {mine && <PersonListings personId={null} />}

      {error && <StateMessage kind="error" message={`Could not load services: ${error}`} />}
      {rows && !error && rows.length === 0 && (
        <StateMessage kind="empty" message={category || q ? 'No match.' : 'Nobody has listed a service yet. Be the first: tap "List my services".'} />
      )}
      <ul className="dir-list">
        {(rows ?? []).map((s) => (
          <li key={s.id} className="service-card surface">
            <div className="service-head">
              <strong>{s.business_name}</strong>
              <span className="tag">{categoryLabel(s.category)}</span>
              {s.hidden && <span className="tag">Hidden</span>}
            </div>
            <p>{s.description}</p>
            {s.service_area && <p className="muted"><Icon name="map-pin" size={14} /> {s.service_area}</p>}
            <p className="muted"><Icon name="user" size={14} /> {s.owner_name}{s.house_no ? `, door ${s.house_no}` : ''}</p>
            <div className="row">
              <a className="btn-icon press" href={callHref(s.contact_phone)}><Icon name="phone" size={18} />Call {displayPhone(s.contact_phone)}</a>
              <a className="secondary press" href={whatsappHref(s.contact_phone)} target="_blank" rel="noopener noreferrer">
                <Icon name="message-circle" size={18} /> WhatsApp
              </a>
              {isAdmin && (
                <button className="secondary press" onClick={() => setHidden(s, !s.hidden)}>{s.hidden ? 'Unhide' : 'Hide'}</button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
