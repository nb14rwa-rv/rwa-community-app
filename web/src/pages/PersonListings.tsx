import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import ListingForm from './ListingForm'
import { categoryLabel, displayPhone, type Listing } from '../lib/services'
import { useCategories } from '../lib/useCategories'

const MAX = 3

/** One person's own listings with add, edit and delete. personId null = the signed-in resident (resolved here). */
export default function PersonListings({ personId: given, isAdmin = false, defaultDoor = '' }: { personId: string | null; isAdmin?: boolean; defaultDoor?: string }) {
  const [personId, setPersonId] = useState<string | null>(given)
  const [rows, setRows] = useState<Listing[] | null>(null)
  const [editing, setEditing] = useState<Listing | 'new' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { categories, reload: reloadCategories } = useCategories()

  const load = useCallback(async () => {
    let id = given
    if (id === null) {
      const me = await supabase.rpc('my_person_id')
      if (me.error) { setError(me.error.message); return }
      id = (me.data as string | null) ?? null
      setPersonId(id)
    }
    if (!id) { setRows([]); return }
    const { data, error: err } = await supabase.rpc('person_listings', { p_person_id: id })
    if (err) { setError(err.message); return }
    setError(null)
    setRows((data as Listing[] | null) ?? [])
  }, [given])

  useEffect(() => { load() }, [load])

  async function remove(l: Listing) {
    if (!window.confirm(`Remove "${l.business_name}" from the directory?`)) return
    const { error: err } = await supabase.rpc('delete_listing', { p_id: l.id })
    if (err) setError(err.message); else load()
  }

  if (error && !rows) return <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>
  if (!rows) return <p className="muted">Loading…</p>
  if (!personId) return <p className="muted">Your account is not linked to a person yet.</p>

  return (
    <div className="person-listings">
      {rows.map((l) => (
        <div key={l.id} className="listing-mini">
          <div>
            <strong>{l.business_name}</strong> <span className="tag">{categoryLabel(l.category, categories)}</span>
            {l.hidden && <span className="tag">Hidden by committee</span>}
            {l.status !== 'approved' && <span className="tag">{l.status === 'pending' ? 'Waiting for approval' : 'Not approved'}</span>}
            <div className="muted">{displayPhone(l.contact_phone)}</div>
          </div>
          <div className="row">
            <button className="secondary press" onClick={() => setEditing(l)}>Edit</button>
            <button className="secondary press" onClick={() => remove(l)}>Remove</button>
          </div>
        </div>
      ))}
      {editing ? (
        <ListingForm
          personId={personId}
          categories={categories}
          isAdmin={isAdmin}
          defaultDoor={defaultDoor}
          listing={editing === 'new' ? undefined : editing}
          onSaved={() => { setEditing(null); load(); reloadCategories() }}
          onCancel={() => setEditing(null)}
        />
      ) : rows.filter((r) => r.status !== 'rejected').length < MAX ? (
        <button className="btn-icon press" onClick={() => setEditing('new')}><Icon name="check" size={18} />Add a business</button>
      ) : <p className="muted">The most you can list is {MAX}.</p>}
      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
    </div>
  )
}
