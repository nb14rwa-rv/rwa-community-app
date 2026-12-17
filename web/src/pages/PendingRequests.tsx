import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import { requestTitle, STATUS_LABEL, type ChangeRequest } from '../lib/householdRequests'

/** A household's own family-change requests: the ones waiting (with Cancel) and the last few decided. */
export default function PendingRequests({ houseNo, reloadKey = 0 }: { houseNo: string; reloadKey?: number }) {
  const [rows, setRows] = useState<ChangeRequest[]>([])
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('household_change_requests')
      .select('id,house_no,kind,full_name,status,requested_at,decided_at,decision_note')
      .eq('house_no', houseNo).neq('status', 'cancelled').order('requested_at', { ascending: false }).limit(6)
    setRows((data as ChangeRequest[] | null) ?? [])
  }, [houseNo])
  useEffect(() => { void load() }, [load, reloadKey])

  async function cancel(id: string) {
    setError(null)
    const { error: err } = await supabase.rpc('cancel_household_change', { p_id: id })
    if (err) { setError(err.message); return }
    void load()
  }

  if (rows.length === 0) return null
  return (
    <section className="surface profile-prompt" aria-label="Requests to the committee">
      <div>
        <strong>Your requests to the committee</strong>
        <ul className="plain">
          {rows.map((r) => (
            <li key={r.id}>
              {requestTitle(r)} · <span className="muted">{STATUS_LABEL[r.status]}{r.status === 'rejected' && r.decision_note ? `: ${r.decision_note}` : ''}</span>
              {r.status === 'pending' && <> <button className="quiet press" onClick={() => cancel(r.id)}>Cancel</button></>}
            </li>
          ))}
        </ul>
        {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
      </div>
    </section>
  )
}
