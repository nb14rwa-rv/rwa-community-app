import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import AdminSection from '../components/AdminSection'
import { claimAgeDays, isOverdueClaim } from '../lib/claims'
import { formatDate } from '../lib/fees'
import { refreshPendingClaims } from '../lib/pendingClaims'

type QueueRow = {
  id: string; person_id: string; full_name: string; house_no: string | null; payer_kind: string | null
  amount: number; upi_ref: string; paid_on: string; created_at: string; dues: number
}
const today = () => new Date().toISOString().slice(0, 10)

/** Admin: residents' "I've paid" claims, oldest first. Confirm records the payment; Reject needs a reason the resident sees. */
export default function PaymentClaimsSection() {
  const [rows, setRows] = useState<QueueRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<{ id: string; kind: 'confirm' | 'reject' } | null>(null)
  const [amount, setAmount] = useState('')
  const [paidOn, setPaidOn] = useState(today())
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [now] = useState(() => new Date())

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.rpc('admin_payment_claims')
    if (err) { setError(err.message); setRows([]); return }
    setError(null)
    setRows((data as QueueRow[] | null) ?? [])
    refreshPendingClaims()
  }, [])
  useEffect(() => { load() }, [load])

  async function run(call: PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true); setError(null)
    const { error: err } = await call
    setBusy(false)
    if (err) { setError(err.message); return }
    setMode(null); setReason('')
    load()
  }
  const confirm = (r: QueueRow) => {
    const n = Number(amount)
    if (!Number.isInteger(n) || n <= 0) { setError('Enter the amount in whole rupees.'); return }
    return run(supabase.rpc('confirm_payment_claim', { p_claim_id: r.id, p_amount: n, p_paid_on: paidOn }))
  }
  const reject = (r: QueueRow) => {
    if (!reason.trim()) { setError('Enter the reason; the resident sees it.'); return }
    return run(supabase.rpc('reject_payment_claim', { p_claim_id: r.id, p_reason: reason.trim() }))
  }
  const open = (r: QueueRow, kind: 'confirm' | 'reject') => {
    setMode({ id: r.id, kind }); setAmount(String(r.amount)); setPaidOn(r.paid_on); setReason(''); setError(null)
  }

  return (
    <AdminSection icon="indian-rupee" title="Payment claims" count={rows?.length ?? 0}>
      {rows === null && <p className="muted">Loading…</p>}
      {rows !== null && rows.length === 0 && !error && <p className="muted">No claims waiting.</p>}
      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
      {(rows ?? []).map((r) => {
        const overdue = isOverdueClaim(r.created_at, now)
        const days = claimAgeDays(r.created_at, now)
        return (
          <article key={r.id} className="queue-item">
            <div className="queue-head">
              <span className="queue-title"><span className="door">{r.house_no ?? '—'}</span> · {r.full_name}</span>
              {r.payer_kind && <span className="pill">{r.payer_kind === 'T' ? 'Tenant' : 'Owner'}</span>}
              {overdue && <span className="pill pill-warn"><Icon name="clock" size={14} />Overdue</span>}
            </div>
            <p className="queue-meta">
              <span>Rs {r.amount}</span>
              <span>Ref {r.upi_ref}</span>
              <span>Paid {formatDate(r.paid_on)}</span>
              <span>{days === 0 ? 'Submitted today' : `Submitted ${days} day${days === 1 ? '' : 's'} ago`}</span>
              <span>Dues now Rs {r.dues}</span>
            </p>
            {mode?.id === r.id && mode.kind === 'confirm' && (
              <div className="role-row">
                <label>Amount (Rs)<input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
                <label>Payment date<input type="date" max={today()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} /></label>
                <button className="btn-icon press" disabled={busy} onClick={() => confirm(r)}><Icon name="check" size={18} />{busy ? 'Saving…' : 'Confirm payment'}</button>
                <button className="quiet neutral press" onClick={() => setMode(null)}>Back</button>
              </div>
            )}
            {mode?.id === r.id && mode.kind === 'reject' && (
              <div className="role-row">
                <label>Reason (the resident sees it)
                  <input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
                </label>
                <button className="btn-icon press" disabled={busy} onClick={() => reject(r)}>{busy ? 'Saving…' : 'Reject'}</button>
                <button className="quiet neutral press" onClick={() => setMode(null)}>Back</button>
              </div>
            )}
            {mode?.id !== r.id && (
              <div className="queue-actions">
                <button className="btn-icon press" onClick={() => open(r, 'confirm')}><Icon name="check" size={18} />Confirm</button>
                <button className="secondary press" onClick={() => open(r, 'reject')}>Reject</button>
              </div>
            )}
          </article>
        )
      })}
    </AdminSection>
  )
}
