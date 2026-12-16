import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import CategoriesAdmin from './CategoriesAdmin'
import AdminSection from '../components/AdminSection'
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
  const [catKey, setCatKey] = useState(0)

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.rpc('pending_listings')
    if (err) { setError(err.message); setRows([]); return }
    setError(null)
    setRows((data as Pending[] | null) ?? [])
  }, [])
  useEffect(() => { load() }, [load])
  // Adding or removing a category refreshes the list here and the dropdown the forms use.
  const categoriesChanged = useCallback(() => { setCatKey((k) => k + 1); void reloadCategories(); void load() }, [reloadCategories, load])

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
    categoriesChanged()
  }

  return (
    <AdminSection icon="briefcase" title="Business listings waiting" count={rows?.length ?? 0}>
      <div className="queue-actions">
        <button className="btn-icon press" onClick={() => setAdding(true)}><Icon name="briefcase" size={18} />Add business</button>
      </div>
      <form className="inline-form" onSubmit={addCategory}>
        <input value={newCat} maxLength={40} placeholder="New category, e.g. Tailoring" aria-label="New category name" onChange={(e) => setNewCat(e.target.value)} />
        <button className="secondary press" type="submit">Add category</button>
      </form>
      <CategoriesAdmin refreshKey={catKey} onChanged={categoriesChanged} onMessage={setMsg} />
      {msg && <p className="callout" role="status">{msg}</p>}
      {error && <StateMessage kind="error" message={`Could not load listings: ${error}`} />}
      {rows && !error && rows.length === 0 && <StateMessage kind="empty" message="Nothing waiting." />}
      {(rows ?? []).map((p) => (
        <article key={p.id} className="queue-item">
          <div className="queue-head">
            <span className="queue-title">{p.business_name}</span>
            <span className="pill pill-info">{p.category_label}</span>
            {p.category_pending && <span className="pill pill-warn"><Icon name="clock" size={14} />New category: needs approval</span>}
          </div>
          {p.description && <p className="queue-note">{p.description}</p>}
          <p className="queue-meta">
            <span><Icon name="house" size={14} />{p.door_no ? `Door ${p.door_no}` : 'Door not set'}</span>
            {p.contact_phone && <span><Icon name="phone" size={14} />{displayPhone(p.contact_phone)}</span>}
            {p.address && <span><Icon name="map-pin" size={14} />{p.address}</span>}
            {p.website && <span><Icon name="external-link" size={14} />{p.website}</span>}
            {p.submitted_by && <span><Icon name="user" size={14} />from {p.submitted_by}{p.submitter_house ? ` (${p.submitter_house})` : ''}</span>}
          </p>
          {p.hidden && <p className="queue-note">Hidden: it will stay out of the directory after approval until unhidden.</p>}
          <div className="queue-actions">
            <button className="btn-icon press" onClick={() => decide(p, 'approved')}><Icon name="check" size={18} />Approve</button>
            <button className="quiet press" onClick={() => decide(p, 'rejected')}>Reject</button>
          </div>
        </article>
      ))}
      <BottomSheet open={adding} title="Add a business" onClose={closeAdd}>
        {adding && <ListingForm personId={null} isAdmin categories={categories} onSaved={(m) => { setAdding(false); setMsg(m); categoriesChanged() }} onCancel={closeAdd} />}
      </BottomSheet>
    </AdminSection>
  )
}
