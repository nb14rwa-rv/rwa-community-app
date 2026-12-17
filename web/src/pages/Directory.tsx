import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import { WhatsAppIcon } from '../components/WhatsAppIcon'
import StateMessage from '../components/StateMessage'
import Services from './Services'
import { telHref, whatsappChatUrl } from '../lib/memberFormat'
import { BLOOD_GROUPS, filterDirectory, groupByHouse } from '../lib/profileUtils'

type Row = { house_no: string; full_name: string; phone: string | null; claimed: boolean; occupation: string | null; blood_group: string | null }

const byHouse = (a: Row, b: Row) =>
  a.house_no.localeCompare(b.house_no, undefined, { numeric: true }) || a.full_name.localeCompare(b.full_name)

// Admins see everyone on the imported roll and which people have not been claimed yet.
// Residents only see confirmed people, through the directory() function: name, house and opted-in phone.
async function load(isAdmin: boolean): Promise<{ rows: Row[]; error: string | null }> {
  if (isAdmin) {
    const { data, error } = await supabase
      .from('people')
      .select('house_no,full_name,phone,show_phone,confirmed,occupation,blood_group,share_occupation,share_blood_donor,age')
      .not('house_no', 'is', null)
      .limit(5000)
    if (error) return { rows: [], error: error.message }
    const rows = (data ?? []).map((p) => ({
      house_no: p.house_no as string,
      full_name: p.full_name as string,
      phone: p.show_phone ? (p.phone as string | null) : null,
      claimed: Boolean(p.confirmed),
      // Admins see the same shared details residents see, not the private ones.
      occupation: p.share_occupation ? (p.occupation as string | null) : null,
      blood_group: p.share_blood_donor && (p.age as number | null) !== null && (p.age as number) >= 18 ? (p.blood_group as string | null) : null,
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
  // Keep the search bar (and, on Services, the category headings) directly under the sticky header.
  useEffect(() => {
    const header = document.querySelector('header')
    if (!header) return
    const set = () => document.documentElement.style.setProperty('--header-h', `${header.offsetHeight}px`)
    set()
    const ro = new ResizeObserver(set)
    ro.observe(header)
    return () => ro.disconnect()
  }, [])

  const tab = params.get('tab') === 'people' ? 'people' : 'services'
  const selectTab = (t: 'people' | 'services') => {
    const next = new URLSearchParams(params)
    if (t === 'people') next.set('tab', 'people'); else next.delete('tab')
    setParams(next, { replace: true })
  }
  return (
    <section>
      <h2>Directory</h2>
      <div className="seg glass" role="tablist" style={{ '--seg-i': tab === 'people' ? 1 : 0 } as CSSProperties}>
        <span className="seg-indicator" aria-hidden="true" />
        <button role="tab" className="seg-tab" id="tab-services" aria-selected={tab === 'services'} aria-controls="panel-dir" onClick={() => selectTab('services')}>Services</button>
        <button role="tab" className="seg-tab" id="tab-people" aria-selected={tab === 'people'} aria-controls="panel-dir" onClick={() => selectTab('people')}>People</button>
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
  const [group, setGroup] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    load(isAdmin).then((r) => {
      setRows(r.rows)
      setError(r.error)
      setLoaded(true)
    })
  }, [isAdmin])

  const shown = useMemo(() => filterDirectory(rows, q, group), [rows, q, group])
  const households = useMemo(() => groupByHouse(shown), [shown])
  const filtering = q.trim() !== '' || group !== ''
  const donorCount = rows.filter((r) => r.blood_group).length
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
          placeholder="Search by house number, name or occupation"
          aria-label="Search the directory by house number, name or occupation"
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
      {loaded && !error && donorCount > 0 && (
        <div className="blood-filter" role="group" aria-label="Find a blood donor by group">
          <span className="muted">Blood donors</span>
          {BLOOD_GROUPS.map((g) => (
            <button key={g} type="button" className={group === g ? 'chip on press' : 'chip press'} aria-pressed={group === g} onClick={() => setGroup(group === g ? '' : g)}>{g}</button>
          ))}
        </div>
      )}
      {error && <StateMessage kind="error" message={`Could not load the directory: ${error}`} />}
      {loaded && !error && rows.length === 0 && (
        <StateMessage kind="empty" message="No residents are listed yet. Residents appear here once their house claim has been approved." />
      )}
      {loaded && !error && rows.length > 0 && shown.length === 0 && <StateMessage kind="nomatch" message="No match." />}
      {loaded && !error && filtering && shown.length > 0 && (
        <p className="muted dir-count" aria-live="polite">
          {`${shown.length} ${shown.length === 1 ? 'person' : 'people'} at ${households.length} ${households.length === 1 ? 'house' : 'houses'}`}
        </p>
      )}
      <ul className="dir-list">
        {households.map((h, i) => (
          <li
            key={h.house_no.toLowerCase()}
            className={i < 12 ? 'dir-row surface rise' : 'dir-row surface'}
            style={i < 12 ? ({ '--i': i } as CSSProperties) : undefined}
          >
            {isAdmin
              ? <Link className="door-tile" to={`/door?no=${encodeURIComponent(h.house_no)}`} aria-label={`Open door ${h.house_no}`}><strong className="house-no" data-long={h.house_no.length > 5 ? '' : undefined}>{h.house_no}</strong></Link>
              : <span className="door-tile" role="img" aria-label={`Door ${h.house_no}`}><strong className="house-no" data-long={h.house_no.length > 5 ? '' : undefined}>{h.house_no}</strong></span>}
            <ul className="dir-body dir-members">
              {h.members.map((r, j) => (
                <li key={j} className="dir-member">
                  <span className="dir-name"><Icon name="user" size={16} />{r.full_name}</span>
                  {r.occupation && <span className="dir-occupation"><Icon name="briefcase" size={16} />{r.occupation}</span>}
                  {r.blood_group && <span className="tag donor-tag">Blood {r.blood_group} donor</span>}
                  {isAdmin && !r.claimed && <span className="tag">not claimed</span>}
                  {r.phone && (
                    <span className="dir-phone">
                      <a className="dir-act" href={telHref(r.phone)} aria-label={`Call ${r.full_name}, ${r.phone}`}><Icon name="phone" size={16} />{r.phone}</a>
                      {whatsappChatUrl(r.phone) && (
                        <a className="dir-act" href={whatsappChatUrl(r.phone)!} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${r.full_name}`}><WhatsAppIcon size={16} />WhatsApp</a>
                      )}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </>
  )
}
