import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import { WhatsAppIcon } from '../components/WhatsAppIcon'
import StateMessage from '../components/StateMessage'
import Services from './Services'
import { telHref, whatsappChatUrl } from '../lib/memberFormat'
import FilterSheet from '../components/FilterSheet'
import { groupByHouse } from '../lib/profileUtils'
import { doorLabel } from '../lib/subBadge'
import { useDoorStatus } from '../lib/useDoorStatus'
import { EMPTY_FILTERS, activeGroups, applyFilters, doorKey, filterOptions, type DirPerson, type DoorInfo, type Filters } from '../lib/directoryFilter'
import { compareDoors } from '../lib/households'
import { ageFromDob } from '../lib/dob'

type Row = DirPerson

const byHouse = (a: Row, b: Row) =>
  a.house_no.localeCompare(b.house_no, undefined, { numeric: true }) || a.full_name.localeCompare(b.full_name)

/** Every person_id with at least one phone row, read in pages so a server row cap can never make people look number-less. */
async function phoneOwners(): Promise<{ data: { person_id: string }[] | null; error: { message: string } | null }> {
  const all: { person_id: string }[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('person_phones').select('person_id').order('id').range(from, from + 999)
    if (error) return { data: null, error }
    all.push(...((data as { person_id: string }[] | null) ?? []))
    if (!data || data.length < 1000) return { data: all, error: null }
  }
}

// Admins see everyone on the imported roll and which people have not been claimed yet.
// Residents only see each door's head of family and opted-in people, through directory(): name, house and opted-in phone.
async function load(isAdmin: boolean): Promise<{ rows: Row[]; error: string | null }> {
  if (isAdmin) {
    const [{ data, error }, phones] = await Promise.all([supabase
      .from('people')
      .select('id,house_no,full_name,phone,show_phone,confirmed,occupation,blood_group,share_occupation,share_blood_donor,dob,gender')
      .not('house_no', 'is', null)
      .limit(5000), phoneOwners()])
    if (error) return { rows: [], error: error.message }
    if (phones.error) return { rows: [], error: phones.error.message }
    const withNumber = new Set((phones.data ?? []).map((r) => r.person_id as string))
    const rows = (data ?? []).map((p) => {
      const age = ageFromDob(p.dob as string | null)
      return {
      house_no: p.house_no as string,
      full_name: p.full_name as string,
      phone: p.show_phone ? (p.phone as string | null) : null,
      claimed: Boolean(p.confirmed),
      // Admins see the same shared details residents see, not the private ones.
      occupation: p.share_occupation ? (p.occupation as string | null) : null,
      blood_group: p.share_blood_donor && age !== null && age >= 18 ? (p.blood_group as string | null) : null,
      age,
      gender: p.gender as string | null,
      // Any number counts, imported ones too, and the old single phone column.
      hasMobile: Boolean(p.phone) || withNumber.has(p.id as string),
      }
    })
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

  // Admins land on the people list (it replaced the Households page); residents on Services.
  const tab = params.get('tab') === 'people' || (isAdmin && params.get('tab') !== 'services') ? 'people' : 'services'
  const selectTab = (t: 'people' | 'services') => {
    const next = new URLSearchParams(params)
    next.set('tab', t)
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

function StatusTile({ houseNo, door }: { houseNo: string; door: DoorInfo | undefined }) {
  const status = door?.sub_status ?? 'none'
  return (
    <span className={`door-tile tile-${status}`} role="img" aria-label={doorLabel(houseNo, status)}>
      {status === 'paid' && <Icon name="check" size={16} />}
      {status === 'unpaid' && <Icon name="circle" size={16} />}
      <strong className="house-no" data-long={houseNo.length > 5 ? '' : undefined}>{houseNo}</strong>
    </span>
  )
}

function PeopleDirectory({ isAdmin }: { isAdmin: boolean }) {
  const [rows, setRows] = useState<Row[]>([])
  const [q, setQ] = useState('')
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS)
  const [sheet, setSheet] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const door = useDoorStatus(isAdmin)

  useEffect(() => {
    load(isAdmin).then((r) => {
      setRows(r.rows)
      setError(r.error)
      setLoaded(true)
    })
  }, [isAdmin])

  const shown = useMemo(() => applyFilters(rows, door.doors, filters, q), [rows, door.doors, filters, q])
  const options = useMemo(() => filterOptions(rows, [...door.doors.values()]), [rows, door.doors])
  const filtering = q.trim() !== '' || activeGroups(filters) > 0
  const households = useMemo(() => {
    const groups = groupByHouse(shown)
    // An admin also sees doors with nobody on the roll, until a search or filter narrows the list.
    if (isAdmin && !filtering) {
      const have = new Set(groups.map((g) => doorKey(g.house_no)))
      for (const d of door.doors.values()) if (!have.has(doorKey(d.house_no))) groups.push({ house_no: d.house_no, members: [] })
      groups.sort((a, b) => compareDoors(a.house_no, b.house_no))
    }
    return groups
  }, [shown, door.doors, isAdmin, filtering])
  const unclaimed = rows.filter((r) => !r.claimed).length
  const nActive = activeGroups(filters)

  return (
    <>
      {isAdmin && loaded && !error && rows.length > 0 && (
        <p className="muted">
          {rows.length} people on the roll, {unclaimed} not yet claimed. Only admins see unclaimed people; residents see
          only each door&apos;s head of family and people who opted in. Tap a door to open it.
        </p>
      )}
      <div className="dir-tools">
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
        <button type="button" className={nActive > 0 ? 'filter-btn press' : 'filter-btn secondary press'} onClick={() => setSheet(true)}
          aria-label={nActive > 0 ? `Filter, ${nActive} active` : 'Filter'}>
          <Icon name="sliders-horizontal" size={18} />Filter{nActive > 0 && <b aria-hidden="true">{nActive}</b>}
        </button>
      </div>
      <FilterSheet open={sheet} onClose={() => setSheet(false)} options={options} value={filters} onApply={setFilters} isAdmin={isAdmin} />
      {error && <StateMessage kind="error" message={`Could not load the directory: ${error}`} />}
      {loaded && !error && rows.length === 0 && (
        <StateMessage kind="empty" message="No residents are listed yet. Residents appear here once their house claim has been approved." />
      )}
      {loaded && !error && rows.length > 0 && households.length === 0 && <StateMessage kind="nomatch" message="No match." />}
      {loaded && !error && filtering && (
        <div className="dir-bar">
          <p className="muted dir-count" aria-live="polite">
            {`${shown.length} ${shown.length === 1 ? 'person' : 'people'} at ${households.length} ${households.length === 1 ? 'house' : 'houses'}`}
          </p>
          {nActive > 0 && <button type="button" className="chip press" onClick={() => setFilters(EMPTY_FILTERS)}><Icon name="x" size={14} /> Clear filters</button>}
        </div>
      )}
      <ul className="dir-list">
        {households.map((h, i) => (
          <li
            key={h.house_no.toLowerCase()}
            className={i < 12 ? 'dir-row surface rise' : 'dir-row surface'}
            style={i < 12 ? ({ '--i': i } as CSSProperties) : undefined}
          >
            {isAdmin && <Link className="dir-open" to={`/door?no=${encodeURIComponent(h.house_no)}`} aria-label={`Open door ${h.house_no}`} />}
            <StatusTile houseNo={h.house_no} door={door.doors.get(doorKey(h.house_no))} />
            <ul className="dir-body dir-members">
              {h.members.length === 0 && <li className="dir-member muted">No name listed</li>}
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
            {isAdmin && <Icon name="chevron-right" size={20} className="dir-chevron" />}
          </li>
        ))}
      </ul>
    </>
  )
}
