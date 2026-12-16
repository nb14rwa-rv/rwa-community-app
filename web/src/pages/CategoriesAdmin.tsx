import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'

export type AdminCategory = { slug: string; label: string; status: 'approved' | 'pending'; listing_count: number }

/** Admin: every category with how many businesses use it, and Remove (moving its businesses to another category). */
export default function CategoriesAdmin({ refreshKey, onChanged, onMessage }: {
  refreshKey: number; onChanged: () => void; onMessage: (m: string) => void
}) {
  const [rows, setRows] = useState<AdminCategory[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.rpc('admin_categories')
    if (err) { setError(err.message); setRows([]); return }
    setError(null)
    setRows((data as AdminCategory[] | null) ?? [])
  }, [])
  useEffect(() => { load() }, [load, refreshKey])

  const current = (rows ?? []).find((c) => c.slug === removing) ?? null
  const targets = (rows ?? []).filter((c) => c.status === 'approved' && c.slug !== removing)

  function start(c: AdminCategory) { setRemoving(c.slug); setTarget(''); }

  async function confirm() {
    if (!current) return
    if (current.listing_count > 0 && !target) return
    setBusy(true)
    const { data, error: err } = await supabase.rpc('remove_category', { p_slug: current.slug, p_move_to: current.listing_count > 0 ? target : null })
    setBusy(false)
    if (err) { onMessage(err.message); return }
    const moved = (data as number | null) ?? 0
    const to = targets.find((c) => c.slug === target)?.label
    onMessage(moved > 0 ? `Removed "${current.label}" and moved ${moved} ${moved === 1 ? 'business' : 'businesses'} to ${to}.` : `Removed "${current.label}".`)
    setRemoving(null)
    onChanged()
  }

  if (error) return <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>Could not load categories: {error}</span></p>
  if (!rows) return null
  return (
    <details className="cat-list">
      <summary>All categories <span className="count-badge zero">{rows.length}</span></summary>
      <ul className="plain">
        {rows.map((c) => (
          <li key={c.slug} className="cat-row">
            <div className="queue-head">
              <span className="queue-title">{c.label}</span>
              {c.status === 'pending' && <span className="pill pill-warn"><Icon name="clock" size={14} />Waiting for approval</span>}
              <span className="queue-note">{c.listing_count} {c.listing_count === 1 ? 'business' : 'businesses'}</span>
              {c.slug !== 'other' && <button type="button" className="quiet press" onClick={() => start(c)} aria-label={`Remove ${c.label}`}>Remove</button>}
            </div>
            {removing === c.slug && (
              <div className="role-row">
                {c.listing_count > 0 ? (
                  <label>{c.listing_count} {c.listing_count === 1 ? 'business uses' : 'businesses use'} this. Move {c.listing_count === 1 ? 'it' : 'them'} to
                    <select value={target} onChange={(e) => setTarget(e.target.value)}>
                      <option value="">Choose a category</option>
                      {targets.map((t) => <option key={t.slug} value={t.slug}>{t.label}</option>)}
                    </select>
                  </label>
                ) : <p className="queue-note">No business uses this category.</p>}
                <button type="button" className="btn-icon press" disabled={busy || (c.listing_count > 0 && !target)} onClick={confirm}>
                  <Icon name="check" size={18} />{c.listing_count > 0 ? 'Move and remove' : 'Remove'}
                </button>
                <button type="button" className="secondary press" onClick={() => setRemoving(null)}>Cancel</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </details>
  )
}
