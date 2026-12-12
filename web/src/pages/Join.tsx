import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase, signInWithGoogle, signInAnonymously } from '../lib/supabase'
import { parseInviteToken } from '../lib/invite'
import { stashInvite } from '../lib/pendingInvite'
import { getTurnstileToken } from '../lib/turnstile'
import { Icon } from '../components/Icon'

const INVALID = 'This link is no longer valid. Ask the committee for a new one.'
const siteKey = ((import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) ?? '').trim()

type Preview = { first_name: string; surname_initial: string; house_no: string }
type State = { kind: 'loading' } | { kind: 'invalid' } | { kind: 'ready'; preview: Preview }

export default function Join() {
  const navigate = useNavigate()
  const token = useRef<string | null | undefined>(undefined)
  const widget = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    // Read the fragment once, then take it out of the address bar and history.
    if (token.current === undefined) {
      token.current = parseInviteToken(window.location.hash)
      history.replaceState(null, '', window.location.pathname)
    }
    const t = token.current
    if (!t) { setState({ kind: 'invalid' }); return }
    let live = true
    supabase.rpc('invite_preview', { p_token: t }).then(({ data, error }) => {
      if (!live) return
      const row = Array.isArray(data) ? (data[0] as Preview | undefined) : undefined
      setState(error || !row ? { kind: 'invalid' } : { kind: 'ready', preview: row })
    })
    return () => { live = false }
  }, [])

  async function google() {
    if (!token.current) return
    setError(null)
    stashInvite(token.current)
    try { await signInWithGoogle() } catch (e) { setError((e as Error).message) }
  }

  async function phoneOnly() {
    if (!token.current || !widget.current) return
    setBusy(true); setError(null)
    try {
      const captcha = await getTurnstileToken(siteKey, widget.current)
      await signInAnonymously(captcha)
      const { data, error } = await supabase.rpc('redeem_invite', { p_token: token.current })
      if (error || data !== true) { setState({ kind: 'invalid' }); return }
      navigate('/')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (state.kind === 'loading') return <p className="muted">Checking your link…</p>
  if (state.kind === 'invalid') {
    return (
      <section className="card surface">
        <h1>NB 14th Block RWA</h1>
        <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{INVALID}</span></p>
      </section>
    )
  }

  const p = state.preview
  return (
    <section className="glass-hero signin">
      <h1>NB 14th Block RWA</h1>
      <p>Hi {p.first_name} {p.surname_initial}., house {p.house_no}. Is this you?</p>
      <button className="btn-icon press" onClick={google} disabled={busy}><Icon name="log-in" size={20} />Continue with Google</button>
      {siteKey ? (
        <button className="btn-icon press" onClick={phoneOnly} disabled={busy}>{busy ? 'Checking…' : 'Just this phone'}</button>
      ) : (
        <p className="muted">“Just this phone” sign-in is not available right now (human check is not configured).</p>
      )}
      <div ref={widget} />
      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
      <p className="muted">“Just this phone” keeps you signed in on this phone only.</p>
    </section>
  )
}
