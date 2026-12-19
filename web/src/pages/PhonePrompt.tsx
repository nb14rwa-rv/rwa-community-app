import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import { normalizeMobile } from '../lib/phone'

type Prompt = { person_id: string; kind: 'add' | 'confirm'; number: string | null }

/**
 * Home banner asking the signed-in person to add their mobile number, or to confirm the one on file.
 * Optional: "Not now" hides it for 30 days (kept on the server). Shows nothing when there is nothing to ask.
 */
export default function PhonePrompt() {
  const [prompt, setPrompt] = useState<Prompt | null>(null)
  const [changing, setChanging] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [thanks, setThanks] = useState(false)

  useEffect(() => {
    let live = true
    supabase.rpc('my_phone_prompt').then(({ data, error: err }) => {
      if (!live || err) return
      setPrompt(((data as Prompt[] | null) ?? [])[0] ?? null)
    })
    return () => { live = false }
  }, [])

  async function run(call: PromiseLike<{ error: { message: string } | null }>, thanksText = true) {
    setBusy(true); setError(null)
    const { error: err } = await call
    setBusy(false)
    if (err) { setError(err.message); return }
    setPrompt(null); setThanks(thanksText)
  }

  function save(e: React.FormEvent) {
    e.preventDefault()
    const mobile = normalizeMobile(typed)
    if (mobile === null) { setError('Enter a 10-digit mobile number starting with 6, 7, 8 or 9.'); return }
    if (!prompt) return
    void run(supabase.rpc('set_member_phone', { p_person_id: prompt.person_id, p_phone: mobile }))
  }

  if (thanks) return <p className="muted" role="status"><Icon name="circle-check" size={16} /> Thanks, saved.</p>
  if (!prompt) return null

  const showInput = prompt.kind === 'add' || changing
  return (
    <section className="card surface" aria-label="Mobile number">
      <h2>{prompt.kind === 'add' ? 'Add your mobile number' : `Is ${prompt.number} still correct?`}</h2>
      <p className="muted">Optional. The committee uses it for calls and WhatsApp about the association.</p>
      {showInput ? (
        <form className="record-form" onSubmit={save}>
          <label>Mobile number
            <input type="tel" inputMode="numeric" autoComplete="tel-national" value={typed} onChange={(e) => setTyped(e.target.value)} />
          </label>
          {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
          <div className="row">
            <button className="btn-icon press" type="submit" disabled={busy}><Icon name="check" size={18} />Save</button>
            <button className="secondary press" type="button" disabled={busy} onClick={() => void run(supabase.rpc('snooze_phone_prompt'), false)}>Not now</button>
          </div>
        </form>
      ) : (
        <>
          {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
          <div className="row">
            <button className="btn-icon press" type="button" disabled={busy}
              onClick={() => void run(supabase.rpc('confirm_member_phone', { p_person_id: prompt.person_id }))}>
              <Icon name="check" size={18} />Yes, it's correct
            </button>
            <button className="secondary press" type="button" disabled={busy} onClick={() => setChanging(true)}>Change it</button>
            <button className="secondary press" type="button" disabled={busy} onClick={() => void run(supabase.rpc('snooze_phone_prompt'), false)}>Not now</button>
          </div>
        </>
      )}
    </section>
  )
}
