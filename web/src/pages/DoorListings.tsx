import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import ListingForm from './ListingForm'
import { categoryLabel, displayPhone, type Listing } from '../lib/services'
import { useCategories } from '../lib/useCategories'

type Person = { person_id: string; full_name: string }
type Row = Listing & { owner: Person }
const MAX = 3

/**
 * Admin: every business listed by anyone on this door, always visible, with one Add button. It reads the same listings
 * as the Services directory, so an add or edit here shows there and the other way round.
 */
export default function DoorListings({ members, defaultDoor }: { members: Person[]; defaultDoor: string }) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [editing, setEditing] = useState<{ listing?: Listing; personId: string } | null>(null)
  const [pick, setPick] = useState(members[0]?.person_id ?? '')
  const [error, setError] = useState<string | null>(null)
  const { categories, reload: reloadCategories } = useCategories()
  const key = members.map((m) => m.person_id).join(',')

  const load = useCallback(async () => {
    const parts = await Promise.all(members.map(async (m) => {
      const { data, error: err } = await supabase.rpc('person_listings', { p_person_id: m.person_id })
      if (err) throw new Error(err.message)
      return ((data as Listing[] | null) ?? []).map((l) => ({ ...l, owner: m })) as Row[]
    }))
    return parts.flat()
    // members is read through key so a new member list reloads
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const refresh = useCallback(() => {
    load().then((r) => { setRows(r); setError(null) }, (e: Error) => setError(e.message))
  }, [load])

  useEffect(() => { refresh() }, [refresh])

  async function remove(l: Row) {
    if (!window.confirm(`Remove "${l.business_name}" from the directory?`)) return
    const { error: err } = await supabase.rpc('delete_listing', { p_id: l.id })
    if (err) setError(err.message); else refresh()
  }

  if (members.length === 0) return null
  const ownerCount = (id: string) => (rows ?? []).filter((r) => r.owner.person_id === id && r.status !== 'rejected').length
  const canAdd = members.some((m) => ownerCount(m.person_id) < MAX)

  return (
    <section className="door-listings surface" aria-labelledby="door-biz">
      <h3 id="door-biz">Businesses at this door</h3>
      <p className="muted">The same listings as the Services directory: adding or editing here shows there, and the other way round.</p>
      {error && !rows && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
      {!rows && !error && <p className="muted">Loading…</p>}
      {rows && rows.length === 0 && !editing && <p className="muted">No business listed for this door yet.</p>}
      {rows?.map((l) => (
        <div key={l.id} className="listing-mini">
          <div>
            <strong>{l.business_name}</strong> <span className="tag">{categoryLabel(l.category, categories)}</span>
            {l.hidden && <span className="tag">Hidden by committee</span>}
            {l.status !== 'approved' && <span className="tag">{l.status === 'pending' ? 'Waiting for approval' : 'Not approved'}</span>}
            <div className="muted">{l.owner.full_name}{l.contact_phone ? ` · ${displayPhone(l.contact_phone)}` : ''}</div>
          </div>
          <div className="row">
            <button className="secondary press" onClick={() => setEditing({ listing: l, personId: l.owner.person_id })}>Edit</button>
            <button className="secondary press" onClick={() => remove(l)}>Remove</button>
          </div>
        </div>
      ))}
      {editing ? (
        <ListingForm
          personId={editing.personId}
          categories={categories}
          isAdmin
          defaultDoor={defaultDoor}
          listing={editing.listing}
          onSaved={() => { setEditing(null); refresh(); reloadCategories() }}
          onCancel={() => setEditing(null)}
        />
      ) : rows && canAdd ? (
        <div className="door-listings-add">
          {members.length > 1 && (
            <label>For
              <select value={pick} onChange={(e) => setPick(e.target.value)}>
                {members.filter((m) => ownerCount(m.person_id) < MAX).map((m) => <option key={m.person_id} value={m.person_id}>{m.full_name}</option>)}
              </select>
            </label>
          )}
          <button className="btn-icon press" onClick={() => setEditing({ personId: members.some((m) => m.person_id === pick && ownerCount(m.person_id) < MAX) ? pick : members.find((m) => ownerCount(m.person_id) < MAX)!.person_id })}>
            <Icon name="check" size={18} />Add a business
          </button>
        </div>
      ) : rows ? <p className="muted">Everyone on this door has listed the most they can ({MAX}).</p> : null}
      {error && rows && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
    </section>
  )
}
