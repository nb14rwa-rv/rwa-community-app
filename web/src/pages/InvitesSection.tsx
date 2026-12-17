import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import type { InvitePerson } from '../lib/inviteTypes'
import { Icon } from '../components/Icon'
import InvitePanel from './InvitePanel'
import AdminSection from '../components/AdminSection'
import { compareDoors, matchDoor } from '../lib/households'
import { parseAdminInvite } from '../lib/adminLink'

export default function InvitesSection() {
  const [houseNo, setHouseNo] = useState('')
  const [doors, setDoors] = useState<string[]>([])
  const [searched, setSearched] = useState<string | null>(null)
  const [people, setPeople] = useState<InvitePerson[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [doorsLoaded, setDoorsLoaded] = useState(false)
  // Opened from the "Admin:" link in a WhatsApp invite request: the door is searched for you.
  const { search } = useLocation()
  const request = parseAdminInvite(search)
  const autoRan = useRef(false)

  // Admins can read the houses table; the list feeds the door suggestions and spelling check.
  useEffect(() => {
    supabase.from('houses').select('house_no').limit(5000).then(({ data }) => {
      setDoors(((data ?? []) as { house_no: string }[]).map((r) => r.house_no).sort(compareDoors))
      setDoorsLoaded(true)
    })
  }, [])

  async function fetchHouse(h: string) {
    const { data, error: err } = await supabase.rpc('list_person_invites', { p_house_no: h })
    if (err) { setError(err.message); return }
    setPeople((data as InvitePerson[] | null) ?? [])
    setSearched(h)
  }

  async function lookup(typed: string) {
    // With the door list loaded, "91 a" and "13-5C" resolve to the real door; an unknown door is caught here.
    const h = doors.length > 0 ? matchDoor(typed, doors) : typed.toUpperCase()
    if (!h) { setError(`There is no door "${typed}". Pick one from the suggestions.`); return }
    setHouseNo(h)
    setBusy(true); setError(null)
    await fetchHouse(h)
    setBusy(false)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const typed = houseNo.trim()
    if (typed) await lookup(typed)
  }

  useEffect(() => {
    if (!request || !doorsLoaded || autoRan.current) return
    autoRan.current = true
    setHouseNo(request.door)
    void lookup(request.door)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doorsLoaded])

  return (
    <AdminSection icon="key-round" title="Invites" defaultOpen>
      {request && (
        <div className="callout" role="status">
          <Icon name="message-circle" size={20} />
          <p>
            <strong>Request from {request.name || 'a resident'}</strong>, door {request.door}
            {request.mobile && <>, mobile {request.mobile}</>}. Pick the matching person below.
          </p>
        </div>
      )}
      <form className="inline-form" onSubmit={submit}>
        <input list="invite-doors" value={houseNo} onChange={(e) => { setHouseNo(e.target.value); setError(null) }}
          placeholder="House number, e.g. 91A or 13-5C" aria-label="House number" autoComplete="off" required />
        <datalist id="invite-doors">{doors.map((d) => <option key={d} value={d} />)}</datalist>
        <button className="btn-icon press" disabled={busy}><Icon name="search" size={18} />{busy ? 'Searching…' : 'Find'}</button>
      </form>
      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
      {searched && people.length === 0 && !error && <p className="muted">No people found for house {searched}.</p>}
      {people.map((p) => (
        <InvitePanel key={p.person_id} person={p} requestMobile={request?.mobile || undefined} onChanged={() => { if (searched) void fetchHouse(searched) }} />
      ))}
    </AdminSection>
  )
}
