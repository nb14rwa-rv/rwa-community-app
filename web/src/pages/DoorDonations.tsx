import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { PAY_MODE_LABEL, formatDate, type PayMode } from '../lib/fees'
import './subscription.css'

type Row = { batch_id: string; donor_name: string; amount: number; method: string; paid_on: string; purpose: string | null; reversed: boolean; event_title: string | null }

/** A household's own donations (date, amount, purpose). Shows nothing when the door has none. Mount keyed by door. */
export default function DoorDonations({ houseNo }: { houseNo: string }) {
  const [rows, setRows] = useState<Row[]>([])
  useEffect(() => {
    let cancelled = false
    supabase.rpc('household_donations', { p_house_no: houseNo }).then(({ data }) => {
      if (!cancelled) setRows((data as Row[] | null) ?? [])
    })
    return () => { cancelled = true }
  }, [houseNo])

  if (rows.length === 0) return null
  return (
    <section className="card surface">
      <h2>Donations, door {houseNo}</h2>
      <ul className="payment-history">
        {rows.map((d) => (
          <li key={d.batch_id}>
            <div className="pay-line">
              <span>
                {formatDate(d.paid_on)} · {d.donor_name} · Rs {d.amount} · {PAY_MODE_LABEL[d.method as PayMode] ?? d.method}
                {d.reversed && <span className="tag">Reversed</span>}
              </span>
            </div>
            {(d.event_title || d.purpose) && <small className="muted">{[d.event_title, d.purpose].filter(Boolean).join(' · ')}</small>}
          </li>
        ))}
      </ul>
    </section>
  )
}
