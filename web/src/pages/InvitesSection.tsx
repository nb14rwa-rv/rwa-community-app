import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import type { InvitePerson } from '../lib/inviteTypes'
import { Icon } from '../components/Icon'
import InvitePanel from './InvitePanel'

export default function InvitesSection() {
  const [houseNo, setHouseNo] = useState('')
  const [searched, setSearched] = useState<string | null>(null)
  const [people, setPeople] = useState<InvitePerson[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function fetchHouse(h: string) {
    const { data, error: err } = await supabase.rpc('list_person_invites', { p_house_no: h })
    if (err) { setError(err.message); return }
    setPeople((data as InvitePerson[] | null) ?? [])
    setSearched(h)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const h = houseNo.trim().toUpperCase()
    if (!h) return
    setBusy(true); setError(null)
    await fetchHouse(h)
    setBusy(false)
  }

  return (
    <section className="card surface">
      <h2>Invites</h2>
      <form onSubmit={submit}>
        <label>House number<input value={houseNo} onChange={(e) => setHouseNo(e.target.value)} placeholder="e.g. 91A or 13-5C" required /></label>
        <button className="btn-icon press" disabled={busy}><Icon name="search" size={18} />{busy ? 'Searching…' : 'Find people'}</button>
      </form>
      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
      {searched && people.length === 0 && !error && <p className="muted">No people found for house {searched}.</p>}
      {people.map((p) => (
        <InvitePanel key={p.person_id} person={p} onChanged={() => { if (searched) void fetchHouse(searched) }} />
      ))}
    </section>
  )
}
