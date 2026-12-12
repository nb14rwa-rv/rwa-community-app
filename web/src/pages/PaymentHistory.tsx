import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import { formatDate, groupPaymentBatches, PAY_MODE_LABEL, type PayMode, type PaymentBatch, type PaymentRow } from '../lib/fees'

/** Admin view of one person's recorded payments, with a reason-required Reverse. Read through the payments RLS (admins only). */
export default function PaymentHistory({ personId, version, onChanged }: { personId: string; version: number; onChanged: () => void }) {
  const [batches, setBatches] = useState<PaymentBatch[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reversing, setReversing] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    supabase
      .from('payments')
      .select('id, batch_id, amount, method, reference, receipt_no, received_by_name, paid_on, reverses_payment_id, fee_charges!inner(person_id)')
      .eq('fee_charges.person_id', personId)
      .then(({ data, error: err }) => {
        if (cancelled) return
        if (err) { setError(err.message); return }
        setError(null)
        setBatches(groupPaymentBatches((data ?? []) as unknown as PaymentRow[]))
      })
    return () => { cancelled = true }
  }, [personId, version])

  async function reverse(batchId: string) {
    if (!reason.trim()) { setError('Enter the reason for the reversal.'); return }
    setBusy(true); setError(null)
    const { error: err } = await supabase.rpc('reverse_payment', { p_batch_id: batchId, p_reason: reason.trim() })
    setBusy(false)
    if (err) { setError(err.message); return }
    setReversing(null); setReason('')
    onChanged()
  }

  if (error && !batches) return <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>
  if (!batches || batches.length === 0) return <p className="muted">No payments recorded in the app yet.</p>

  return (
    <ul className="payment-history">
      {batches.map((b) => (
        <li key={b.batch_id}>
          <div className="pay-line">
            <span>
              Rs {b.amount} · {PAY_MODE_LABEL[b.method as PayMode] ?? b.method} · {formatDate(b.paid_on)}
              {b.reversed && <span className="tag">Reversed</span>}
            </span>
            {!b.reversed && (
              <button className="secondary press" onClick={() => { setReversing(reversing === b.batch_id ? null : b.batch_id); setReason('') }}>Reverse</button>
            )}
          </div>
          <small className="muted">{b.detail}</small>
          {reversing === b.batch_id && (
            <div className="row">
              <input placeholder="Reason for reversal" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason for reversal" />
              <button className="btn-icon press" disabled={busy} onClick={() => reverse(b.batch_id)}>{busy ? 'Reversing…' : 'Confirm reversal'}</button>
            </div>
          )}
        </li>
      ))}
      {error && <li><p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p></li>}
    </ul>
  )
}
