import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import StateMessage from '../components/StateMessage'
import BottomSheet from '../components/BottomSheet'
import ListingForm from './ListingForm'
import { displayPhone } from '../lib/services'
import { useCategories } from '../lib/useCategories'

type Pending = {
  id: string; category: string; business_name: string; description: string | null; address: string | null
  door_no: string | null; contact_phone: string | null; website: string | null; hidden: boolean; submitted_by: string | null; submitter_house: string | null; created_at: string
  category_label: string; category_pending: boolean
}

/** Admin: approve or reject resident-submitted businesses, and add a business directly. */
export default function ListingsSection() {
  const [rows, setRows] = useState<Pending[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [newCat, setNewCat] = useState('')
  const { categories, reload: reloadCategories } = useCategories()

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.rpc('pending_listings')
    if (err) { setError(err.message); setRows([]); return }
    setError(null)
    setRows((data as Pending[] | null) ?? [])
  }, [])
  useEffect(() => { load() }, [load])

  async function decide(p: Pending, status: 'approved' | 'rejected') {
    const { error: err } = await supabase.rpc('set_listing_status', { p_id: p.id, p_status: status })
    setMsg(err ? err.message : `${status === 'approved' ? 'Approved' : 'Rejected'}: ${p.business_name}`)
    load()
  }
  const closeAdd = useCallback(() => setAdding(false), [])

  async function addCategory(e: React.FormEvent) {
    e.preventDefault()
    const label = newCat.trim()
    if (label.length < 2 || label.length > 40) { setMsg('The category name must be 2 to 40 characters.'); return }
    const { data, error: err } = await supabase.rpc('add_category', { p_label: label })
    if (err) { setMsg(err.message); return }
    const existing = categories.some((c) => c.slug === data)
    setMsg(existing ? `"${label}" already exists as a category.` : `Added the category "${label}".`)
    setNewCat('')
    reloadCategories()
  }

  return (
    <section className="card surface">
      <h2>Business listings waiting ({rows?.length ?? 0})</h2>
      <div className="row">
        <button className="secondary press" onClick={() => setAdding(true)}>Add business</button>
      </div>
      <form className="row" onSubmit={addCategory}>
        <input value={newCat} maxLength={40} placeholder="New category, e.g. Tailoring" aria-label="New category name" onChange={(e) => setNewCat(e.target.value)} />
        <button className="secondary press" type="submit">Add category</button>
      </form>
      {msg && <p className="muted" role="status">{msg}</p>}
      {error && <StateMessage kind="error" message={`Could not load listings: ${error}`} />}
      {rows && !error && rows.length === 0 && <StateMessage kind="empty" message="Nothing waiting." />}
      {(rows ?? []).map((p) => (
        <article key={p.id} className="claim surface">
          <p><strong>{p.business_name}</strong> <span className="tag">{p.category_label}</span>{p.category_pending && <span className="tag">New category: needs approval</span>}</p>
          {p.description && <p>{p.description}</p>}
          {p.address && <p className="muted"><Icon name="map-pin" size={14} /> {p.address}</p>}
          {p.website && <p className="muted">{p.website}</p>}
          {p.hidden && <p className="muted">Hidden: it will stay out of the directory after approval until unhidden.</p>}
          <p className="muted">
            {p.door_no ? `Door ${p.door_no}` : 'Door not set'}
            {p.contact_phone ? ` · ${displayPhone(p.contact_phone)}` : ''}
            {p.submitted_by ? ` · from ${p.submitted_by}${p.submitter_house ? ` (${p.submitter_house})` : ''}` : ''}
          </p>
          <div className="row">
            <button className="btn-icon press" onClick={() => decide(p, 'approved')}><Icon name="check" size={18} />Approve</button>
            <button className="secondary press" onClick={() => decide(p, 'rejected')}>Reject</button>
          </div>
        </article>
      ))}
      <BottomSheet open={adding} title="Add a business" onClose={closeAdd}>
        {adding && <ListingForm personId={null} isAdmin categories={categories} onSaved={(m) => { setAdding(false); setMsg(m); load(); reloadCategories() }} onCancel={closeAdd} />}
      </BottomSheet>
    </section>
  )
}
