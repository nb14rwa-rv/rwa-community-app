import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import AdminSection from '../components/AdminSection'
import { donationLedger, type DonationRow } from '../lib/donations'
import { PAY_MODE_LABEL, formatDate, type PayMode } from '../lib/fees'
import './subscription.css'

const SHOWN = 50

/** Admin: the latest donations, each with a Reverse action (a reason is required; the original row stays on record). */
export default function DonationsSection() {
  const [rows, setRows] = useState<DonationRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reversing, setReversing] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const { data, error: err } = await supabase
      .from('donations')
      .select('id,batch_id,donor_name,house_no,amount,method,paid_on,purpose,reverses_donation_id,created_at')
      .order('created_at', { ascending: false }).limit(200)
    if (err) { setError(err.message); setRows([]); return }
    setError(null)
    setRows((data as DonationRow[] | null) ?? [])
  }, [])
  useEffect(() => { load() }, [load])

  async function reverse(batchId: string) {
    if (!reason.trim()) { setError('Enter the reason for the reversal.'); return }
    setBusy(true); setError(null)
    const { error: err } = await supabase.rpc('reverse_donation', { p_batch_id: batchId, p_reason: reason.trim() })
    setBusy(false)
    if (err) { setError(err.message); return }
    setReversing(null); setReason('')
    load()
  }

  const ledger = donationLedger(rows ?? []).slice(0, SHOWN)

  return (
    <AdminSection icon="indian-rupee" title="Donations">
      {rows === null && <p className="muted">Loading…</p>}
      {rows !== null && ledger.length === 0 && !error && <p className="muted">No donations recorded yet.</p>}
      <ul className="payment-history">
        {ledger.map((d) => (
          <li key={d.batch_id}>
            <div className="pay-line">
              <span>
                {formatDate(d.paid_on)} · {d.donor_name}{d.house_no ? ` (door ${d.house_no})` : ''} · Rs {d.amount} · {PAY_MODE_LABEL[d.method as PayMode] ?? d.method}
                {d.reversed && <span className="tag">Reversed</span>}
              </span>
              {!d.reversed && (
                <button className="secondary press" onClick={() => { setReversing(reversing === d.batch_id ? null : d.batch_id); setReason('') }}>Reverse</button>
              )}
            </div>
            {d.purpose && <small className="muted">{d.purpose}</small>}
            {reversing === d.batch_id && (
              <div className="row">
                <input placeholder="Reason for reversal" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason for reversal" />
                <button className="btn-icon press" disabled={busy} onClick={() => reverse(d.batch_id)}>{busy ? 'Reversing…' : 'Confirm reversal'}</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
    </AdminSection>
  )
}
