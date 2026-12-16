import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { fyLabel } from '../lib/fees'

type Row = { fy: number; total: number; n: number }

/** Dashboard card: this financial year's donations, net of reversals. Renders nothing when there is no row (not an admin) or on error. */
export default function DonationsCard() {
  const [row, setRow] = useState<Row | null>(null)
  useEffect(() => {
    let cancelled = false
    supabase.rpc('dashboard_donations').then(({ data }) => {
      if (!cancelled) setRow(((data as Row[] | null) ?? [])[0] ?? null)
    })
    return () => { cancelled = true }
  }, [])

  if (!row) return null
  return (
    <section className="card surface">
      <h2>Donations {fyLabel(row.fy)}</h2>
      <p><strong>Rs {row.total}</strong> from {row.n} {row.n === 1 ? 'donation' : 'donations'}. Kept apart from subscriptions and fees.</p>
    </section>
  )
}
