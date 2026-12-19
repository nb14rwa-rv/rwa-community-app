import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'

/** Head of family's Directory switches: listed (on by default) and show phone (off by default). */
export default function DirectoryVisibility({ personId, houseNo, hasPhone }: { personId: string; houseNo: string; hasPhone: boolean }) {
  const [state, setState] = useState<{ hidden: boolean; show_phone: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    supabase.rpc('directory_visibility', { p_house_no: houseNo }).then(({ data }) => {
      if (cancelled || !data) return
      const mine = (data as { person_id: string; hidden: boolean; show_phone: boolean }[]).find((r) => r.person_id === personId)
      if (mine) setState({ hidden: mine.hidden, show_phone: mine.show_phone })
    }, () => { /* the switches simply stay hidden */ })
    return () => { cancelled = true }
  }, [personId, houseNo])

  if (!state) return null

  async function update(next: { hidden: boolean; show_phone: boolean }) {
    setBusy(true); setError(null)
    const { error: err } = await supabase.rpc('set_directory_visibility', {
      p_person_id: personId, p_hidden: next.hidden, p_show_phone: next.hidden ? false : next.show_phone,
    })
    setBusy(false)
    if (err) { setError(err.message); return }
    setState({ hidden: next.hidden, show_phone: next.hidden ? false : next.show_phone })
  }

  return (
    <div className="dir-visibility">
      <label className="check-row">
        <input type="checkbox" checked={!state.hidden} disabled={busy}
          onChange={(e) => update({ hidden: !e.target.checked, show_phone: state.show_phone })} />
        List in the neighbours&apos; Directory (name and door)
      </label>
      {!state.hidden && hasPhone && (
        <label className="check-row">
          <input type="checkbox" checked={state.show_phone} disabled={busy}
            onChange={(e) => update({ hidden: false, show_phone: e.target.checked })} />
          Show phone number
        </label>
      )}
      {!state.hidden && !hasPhone && (
        <p className="muted">Add a mobile number (Edit details) if you want it shown here.</p>
      )}
      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
    </div>
  )
}
