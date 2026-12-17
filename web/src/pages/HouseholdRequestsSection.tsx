import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import AdminSection from '../components/AdminSection'
import { removalWarning, requestTitle, type ChangeKind } from '../lib/householdRequests'
import { ageGenderText, relativeText } from '../lib/memberFormat'

type Row = {
  id: string; house_no: string; kind: ChangeKind; full_name: string; age: number | null; gender: string | null
  relative_type: string | null; relative_name: string | null; phone: string | null; requested_at: string
  is_head: boolean; is_member: boolean
}

/** Admin: family members residents asked to add or remove. Approving runs the same add/remove an admin would. */
export default function HouseholdRequestsSection() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [rejecting, setRejecting] = useState<string | null>(null)
  const [note, setNote] = useState('')

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.rpc('pending_household_changes')
    if (err) { setError(err.message); setRows([]); return }
    setError(null)
    setRows((data as Row[] | null) ?? [])
  }, [])
  useEffect(() => { void load() }, [load])

  async function decide(id: string, approve: boolean) {
    setBusy(id); setError(null)
    const { error: err } = await supabase.rpc('decide_household_change', { p_id: id, p_approve: approve, p_note: approve ? null : note })
    setBusy(null)
    if (err) { setError(err.message); return }
    setRejecting(null); setNote('')
    void load()
  }

  return (
    <AdminSection icon="users" title="Family changes" count={rows?.length ?? 0}>
      {rows === null && <p className="muted">Loading…</p>}
      {rows !== null && rows.length === 0 && !error && <p className="muted">No requests waiting.</p>}
      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
      {(rows ?? []).map((r) => {
        const warn = removalWarning(r)
        const details = [ageGenderText(r.age, r.gender), relativeText(r.relative_type, r.relative_name), r.phone ? `mobile ${r.phone}` : ''].filter(Boolean).join(' · ')
        return (
          <article key={r.id} className="queue-item">
            <div className="queue-head">
              <span className="queue-title"><span className="door">{r.house_no}</span> · {requestTitle(r)}</span>
            </div>
            {details && <p className="queue-meta"><span>{details}</span></p>}
            {warn && <p className="error form-error" role="note"><Icon name="triangle-alert" size={18} /><span>{warn}</span></p>}
            {rejecting === r.id ? (
              <div className="role-row">
                <label>Reason (optional, the household sees it)
                  <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
                </label>
                <button className="btn-icon press" disabled={busy === r.id} onClick={() => decide(r.id, false)}>Reject</button>
                <button className="quiet press" onClick={() => { setRejecting(null); setNote('') }}>Back</button>
              </div>
            ) : (
              <div className="queue-actions">
                <button className="btn-icon press" disabled={busy === r.id} onClick={() => decide(r.id, true)}><Icon name="check" size={18} />Approve</button>
                <button className="secondary press" disabled={busy === r.id} onClick={() => { setRejecting(r.id); setNote('') }}>Reject</button>
              </div>
            )}
          </article>
        )
      })}
    </AdminSection>
  )
}
