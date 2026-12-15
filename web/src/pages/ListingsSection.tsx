import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import StateMessage from '../components/StateMessage'
import BottomSheet from '../components/BottomSheet'
import ListingForm from './ListingForm'
import { categoryLabel, displayPhone } from '../lib/services'

type Pending = {
  id: string; category: string; business_name: string; description: string | null; address: string | null
  door_no: string | null; contact_phone: string | null; website: string | null; hidden: boolean; submitted_by: string | null; submitter_house: string | null; created_at: string
}

/** Admin: approve or reject resident-submitted businesses, and add a business directly. */
export default function ListingsSection() {
  const [rows, setRows] = useState<Pending[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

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

  return (
    <section className="card surface">
      <h2>Business listings waiting ({rows?.length ?? 0})</h2>
      <div className="row">
        <button className="secondary press" onClick={() => setAdding(true)}>Add business</button>
      </div>
      {msg && <p className="muted" role="status">{msg}</p>}
      {error && <StateMessage kind="error" message={`Could not load listings: ${error}`} />}
      {rows && !error && rows.length === 0 && <StateMessage kind="empty" message="Nothing waiting." />}
      {(rows ?? []).map((p) => (
        <article key={p.id} className="claim surface">
          <p><strong>{p.business_name}</strong> <span className="tag">{categoryLabel(p.category)}</span></p>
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
        {adding && <ListingForm personId={null} isAdmin onSaved={(m) => { setAdding(false); setMsg(m); load() }} onCancel={closeAdd} />}
      </BottomSheet>
    </section>
  )
}
