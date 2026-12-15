import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import { NEW_CATEGORY, categoryLabel, validateListing, type Category, type Listing, type ListingForm as Form } from '../lib/services'

/**
 * Create or edit one business listing. personId null = the signed-in resident's own (or, for an admin, a shop with no
 * person). Residents' saves wait for committee approval; admins' go live at once.
 */
export default function ListingForm({ personId, listing, isAdmin, categories, defaultCategory = '', defaultDoor = '', onSaved, onCancel }: {
  personId: string | null; listing?: Listing; isAdmin: boolean; categories: Category[]; defaultCategory?: string; defaultDoor?: string
  onSaved: (message: string) => void; onCancel: () => void
}) {
  const [f, setF] = useState<Form>({
    category: listing?.category ?? defaultCategory,
    new_category: '',
    business_name: listing?.business_name ?? '',
    description: listing?.description ?? '',
    address: listing?.address ?? '',
    door_no: listing?.door_no ?? defaultDoor,
    contact_phone: listing?.contact_phone ?? '',
    website: listing?.website ?? '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof Form, v: string) => setF({ ...f, [k]: v })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const problem = validateListing(f, { isAdmin })
    if (problem) { setError(problem); return }
    setBusy(true); setError(null)
    const { error: err } = await supabase.rpc('save_listing', {
      p_id: listing?.id ?? null,
      p_person_id: personId,
      p_category: f.category === NEW_CATEGORY ? 'other' : f.category,
      p_new_category: f.category === NEW_CATEGORY ? f.new_category.trim() : null,
      p_business_name: f.business_name.trim(),
      p_description: f.description.trim() || null,
      p_address: f.address.trim() || null,
      p_door_no: f.door_no.trim() || null,
      p_contact_phone: f.contact_phone.trim() || null,
      p_website: f.website.trim() || null,
    })
    setBusy(false)
    if (err) { setError(err.message); return }
    onSaved(isAdmin ? 'Saved.' : 'Sent to the committee for approval. It will show once approved.')
  }

  const req = isAdmin ? ' (optional)' : ''
  return (
    <form className="record-form" onSubmit={submit}>
      <label>Category
        <select value={f.category} onChange={(e) => set('category', e.target.value)}>
          <option value="">Choose…</option>
          {categories.map((c) => <option key={c.slug} value={c.slug}>{c.label}{c.status === 'pending' ? ' (waiting for approval)' : ''}</option>)}
          {f.category && f.category !== NEW_CATEGORY && !categories.some((c) => c.slug === f.category) && (
            <option value={f.category}>{categoryLabel(f.category, categories)}</option>
          )}
          <option value={NEW_CATEGORY}>{isAdmin ? 'Add a new category…' : 'Suggest a new category…'}</option>
        </select>
      </label>
      {f.category === NEW_CATEGORY && (
        <label>New category name
          <input value={f.new_category} maxLength={40} onChange={(e) => set('new_category', e.target.value)} />
          {!isAdmin && <span className="muted">The committee approves new categories along with your listing.</span>}
        </label>
      )}
      <label>Business name
        <input value={f.business_name} maxLength={80} onChange={(e) => set('business_name', e.target.value)} />
      </label>
      <label>Business address{req}
        <textarea rows={2} maxLength={200} value={f.address} onChange={(e) => set('address', e.target.value)} />
      </label>
      <label>Contact number{req}
        <input inputMode="tel" value={f.contact_phone} onChange={(e) => set('contact_phone', e.target.value)} />
      </label>
      <label>{isAdmin ? 'Door number (optional)' : 'Door number (where you live)'}
        <input value={f.door_no} maxLength={16} autoCapitalize="characters" onChange={(e) => set('door_no', e.target.value)} />
      </label>
      <label>What you offer (optional)
        <textarea rows={5} maxLength={300} value={f.description} onChange={(e) => set('description', e.target.value)}
          placeholder="Services, timings, rates, anything a neighbour should know. You can use several lines." />
        <span className="muted" aria-live="polite">{300 - f.description.length} characters left</span>
      </label>
      <label>Website (optional)
        <input inputMode="url" value={f.website} placeholder="https://" onChange={(e) => set('website', e.target.value)} />
      </label>
      <p className="muted">Shown to signed-in residents of this community only.{isAdmin ? '' : ' The committee approves each listing first.'}</p>
      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
      <div className="row">
        <button className="btn-icon press" type="submit" disabled={busy}><Icon name="check" size={18} />{busy ? 'Saving…' : isAdmin ? 'Save' : 'Send for approval'}</button>
        <button className="secondary press" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  )
}
