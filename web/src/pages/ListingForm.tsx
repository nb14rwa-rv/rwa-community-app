import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import { CATEGORIES, validateListing, type Listing, type ListingForm as Form } from '../lib/services'

/** Create or edit one service listing. personId null means the signed-in resident's own. */
export default function ListingForm({ personId, listing, onSaved, onCancel }: {
  personId: string | null; listing?: Listing; onSaved: () => void; onCancel: () => void
}) {
  const [f, setF] = useState<Form>({
    category: listing?.category ?? '',
    business_name: listing?.business_name ?? '',
    description: listing?.description ?? '',
    service_area: listing?.service_area ?? '',
    contact_phone: listing?.contact_phone ?? '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof Form, v: string) => setF({ ...f, [k]: v })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const problem = validateListing(f)
    if (problem) { setError(problem); return }
    setBusy(true); setError(null)
    const { error: err } = await supabase.rpc('save_listing', {
      p_id: listing?.id ?? null,
      p_person_id: personId,
      p_category: f.category,
      p_business_name: f.business_name.trim(),
      p_description: f.description.trim(),
      p_service_area: f.service_area.trim() || null,
      p_contact_phone: f.contact_phone.trim(),
    })
    setBusy(false)
    if (err) { setError(err.message); return }
    onSaved()
  }

  return (
    <form className="record-form" onSubmit={submit}>
      <label>What do you do?
        <select value={f.category} onChange={(e) => set('category', e.target.value)}>
          <option value="">Choose…</option>
          {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </label>
      <label>Business or practice name
        <input value={f.business_name} maxLength={80} onChange={(e) => set('business_name', e.target.value)} />
      </label>
      <label>What you offer
        <textarea rows={3} maxLength={300} value={f.description} onChange={(e) => set('description', e.target.value)} />
      </label>
      <label>Area you serve (optional)
        <input value={f.service_area} maxLength={100} onChange={(e) => set('service_area', e.target.value)} />
      </label>
      <label>Contact number
        <input inputMode="tel" value={f.contact_phone} onChange={(e) => set('contact_phone', e.target.value)} />
      </label>
      <p className="muted">Shown to signed-in residents of this community only.</p>
      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
      <div className="row">
        <button className="btn-icon press" type="submit" disabled={busy}><Icon name="check" size={18} />{busy ? 'Saving…' : 'Save'}</button>
        <button className="secondary press" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  )
}
