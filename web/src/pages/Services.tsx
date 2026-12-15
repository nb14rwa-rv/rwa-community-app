import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import StateMessage from '../components/StateMessage'
import BottomSheet from '../components/BottomSheet'
import BusinessRow from './BusinessRow'
import ListingForm from './ListingForm'
import PersonListings from './PersonListings'
import { groupByCategory, type Service } from '../lib/services'
import { useCategories } from '../lib/useCategories'
import './services.css'

/** Business directory: one sideways row per category, with an "add yours" card. Signed-in residents and admins only. */
export default function Services({ isAdmin, defaultDoor = '' }: { isAdmin: boolean; defaultDoor?: string }) {
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<Service[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sheet, setSheet] = useState<{ kind: 'add'; category: string } | { kind: 'edit'; listing: Service } | { kind: 'mine' } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const searching = q.trim() !== ''
  const { categories, loaded: categoriesLoaded, error: categoriesError, reload: reloadCategories } = useCategories()

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.rpc('list_services', { p_category: null, p_q: q.trim() || null })
    if (err) { setError(err.message); setRows([]); return }
    setError(null)
    setRows((data as Service[] | null) ?? [])
  }, [q])

  useEffect(() => {
    const t = setTimeout(() => { load() }, 250)   // light debounce while typing
    return () => clearTimeout(t)
  }, [load])

  async function setHidden(s: Service, hidden: boolean) {
    const { error: err } = await supabase.rpc('set_listing_hidden', { p_id: s.id, p_hidden: hidden })
    if (err) setError(err.message); else load()
  }

  async function remove(s: Service) {
    if (!window.confirm(`Remove "${s.business_name}" from the directory?`)) return
    const { error: err } = await supabase.rpc('delete_listing', { p_id: s.id })
    if (err) setError(err.message); else load()
  }

  const groups = useMemo(() => groupByCategory(rows ?? [], categories), [rows, categories])
  const visible = groups.filter((g) => g.items.length > 0)
  const empty = searching ? [] : groups.filter((g) => g.items.length === 0)
  // Category headings stick just below the sticky header and search bar, so they need the search bar's height.
  useEffect(() => {
    const bar = document.querySelector<HTMLElement>('.services .search-bar')
    if (!bar) return
    const set = () => document.documentElement.style.setProperty('--search-h', `${bar.offsetHeight}px`)
    set()
    const ro = new ResizeObserver(set)
    ro.observe(bar)
    return () => ro.disconnect()
  }, [])
  const closeSheet = useCallback(() => setSheet(null), [])

  function jump(category: string) {
    if (category) document.getElementById(`cat-${category}`)?.scrollIntoView({ block: 'start' })
  }

  return (
    <div className="services">
      <div className="row">
        <select aria-label="Jump to a category" value="" onChange={(e) => jump(e.target.value)}>
          <option value="">Jump to a category…</option>
          {categories.filter((c) => c.status === 'approved').map((c) => <option key={c.slug} value={c.slug}>{c.label}</option>)}
        </select>
      </div>
      <div className="search-bar">
        <Icon name="search" size={20} className="search-icon" />
        <input type="search" inputMode="search" value={q} onChange={(e) => setQ(e.target.value)}
          placeholder="Search a business, service or place" aria-label="Search businesses" autoComplete="off" />
      </div>

      <div className="row">
        <button className="secondary press" onClick={() => setSheet({ kind: 'mine' })}>My listings</button>
        {isAdmin && <button className="secondary press" onClick={() => setSheet({ kind: 'add', category: '' })}>Add business</button>}
      </div>
      {notice && <p className="success" role="status">{notice} <button className="link press" onClick={() => setNotice(null)}>Dismiss</button></p>}

      {error && <StateMessage kind="error" message={`Could not load businesses: ${error}`} />}
      {categoriesError && <StateMessage kind="error" message={`Could not load categories: ${categoriesError}`} onRetry={reloadCategories} />}
      {rows && !error && searching && visible.length === 0 && <StateMessage kind="nomatch" message="No match." />}
      {rows && categoriesLoaded && !categoriesError && visible.map((g, i) => (
        <BusinessRow key={g.category} alt={i % 2 === 1} category={g.category} label={g.label} items={g.items} isAdmin={isAdmin}
          showAdd={!searching} onAdd={(category) => setSheet({ kind: 'add', category })} onHide={setHidden}
          onEdit={(listing) => setSheet({ kind: 'edit', listing })} onRemove={remove} />
      ))}
      {rows && categoriesLoaded && !categoriesError && empty.length > 0 && (
        <section className="biz-empty" aria-labelledby="biz-empty-h">
          <h3 id="biz-empty-h">Nobody listed yet</h3>
          <p className="muted">Tap a category to add the first business.</p>
          <div className="row">
            {empty.map((g) => <button key={g.category} className="secondary press" onClick={() => setSheet({ kind: 'add', category: g.category })}>{g.label}</button>)}
          </div>
        </section>
      )}

      <BottomSheet open={sheet?.kind === 'add'} title="Add a business" onClose={closeSheet}>
        {sheet?.kind === 'add' && (
          <ListingForm personId={null} isAdmin={isAdmin} categories={categories} defaultCategory={sheet.category} defaultDoor={isAdmin ? '' : defaultDoor}
            onSaved={(m) => { setSheet(null); setNotice(m); load(); reloadCategories() }} onCancel={closeSheet} />
        )}
      </BottomSheet>
      <BottomSheet open={sheet?.kind === 'edit'} title="Edit business" onClose={closeSheet}>
        {sheet?.kind === 'edit' && (
          <ListingForm personId={null} isAdmin categories={categories} listing={sheet.listing}
            onSaved={(m) => { setSheet(null); setNotice(m); load(); reloadCategories() }} onCancel={closeSheet} />
        )}
      </BottomSheet>
      <BottomSheet open={sheet?.kind === 'mine'} title="My listings" onClose={closeSheet}>
        {sheet?.kind === 'mine' && <PersonListings personId={null} isAdmin={isAdmin} defaultDoor={defaultDoor} />}
      </BottomSheet>
    </div>
  )
}
