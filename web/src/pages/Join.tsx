import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase, signInWithGoogle, signInAnonymously } from '../lib/supabase'
import { parseInviteToken } from '../lib/invite'
import { stashInvite, clearPendingInvite } from '../lib/pendingInvite'
import { getTurnstileToken, type TurnstileRun } from '../lib/turnstile'
import { isLinked, joinStep } from '../lib/joinFlow'
import { Icon } from '../components/Icon'
import RequestInvite from '../components/RequestInvite'
import { detectPlatform } from '../lib/pwa'

const INVALID = 'This link is no longer valid. Ask the committee for a new one.'
const NO_TOKEN = 'Open the link from your WhatsApp message again.'
const onIphone = typeof navigator !== 'undefined' && detectPlatform(navigator.userAgent, navigator.platform, navigator.maxTouchPoints).os === 'ios'
const siteKey = ((import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) ?? '').trim()

type Preview = { first_name: string; surname_initial: string; house_no: string }
type State =
  | { kind: 'loading' }
  | { kind: 'signedin' }
  | { kind: 'invalid'; message: string }
  | { kind: 'ready'; preview: Preview; signedIn: boolean }

function Brand() {
  return (
    <>
      <img className="signin-logo" src="/brand/rwa-logo-192.png" width={96} height={96} alt="NB 14th Block RWA logo" />
      <h1>NB 14th Block RWA</h1>
    </>
  )
}

function PrivacyFooter() {
  return (
    <footer className="site-footer">
      <Link to="/privacy"><Icon name="lock" size={14} /> Privacy</Link>
    </footer>
  )
}

export default function Join() {
  const navigate = useNavigate()
  const token = useRef<string | null | undefined>(undefined)
  const widget = useRef<HTMLDivElement>(null)
  const human = useRef<TurnstileRun | null>(null)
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
    let live = true
    async function decide() {
      const { data } = await supabase.auth.getSession()
      const signedIn = Boolean(data.session)
      let linked = false
      if (signedIn) {
        const [h, a] = await Promise.all([supabase.rpc('my_house_nos'), supabase.rpc('is_admin')])
        linked = isLinked((h.data as string[] | null) ?? [], Boolean(a.data))
      }
      if (!live) return
      const step = joinStep({ signedIn, linked, hasToken: Boolean(t) })
      if (step === 'already-signed-in') { setState({ kind: 'signedin' }); return }
      if (step === 'no-token' || !t) { setState({ kind: 'invalid', message: NO_TOKEN }); return }
      const { data: rows, error } = await supabase.rpc('invite_preview', { p_token: t })
      if (!live) return
      const row = Array.isArray(rows) ? (rows[0] as Preview | undefined) : undefined
      setState(error || !row ? { kind: 'invalid', message: INVALID } : { kind: 'ready', preview: row, signedIn })
    }
    decide()
    return () => { live = false; human.current?.cancel(); human.current = null }
  }, [])

  async function google() {
    if (!token.current) return
    setError(null)
    stashInvite(token.current)
    try {
      const { error } = await signInWithGoogle()
      if (error) { clearPendingInvite(); setError(error.message) }
    } catch (e) { clearPendingInvite(); setError((e as Error).message) }
  }

  async function phoneOnly() {
    if (!token.current || !widget.current) return
    setBusy(true); setError(null)
    try {
      human.current?.cancel()
      const run = getTurnstileToken(siteKey, widget.current)
      human.current = run
      const captcha = await run.token
      // Stash first so the session loader redeems it, exactly like the Google path.
      stashInvite(token.current)
      try {
        await signInAnonymously(captcha)
      } catch (e) {
        clearPendingInvite()
        throw e
      }
      navigate('/')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  // Already signed in without a house: hand the token to the session loader, which redeems it on '/'.
  function redeemHere() {
    if (!token.current) return
    stashInvite(token.current)
    navigate('/')
  }

  if (state.kind === 'loading') return <p className="muted">Checking your link…</p>
  if (state.kind === 'signedin') {
    return (
      <>
        <section className="glass-hero signin">
          <Brand />
          <p>You're already signed in.</p>
          <div className="signin-actions">
            <Link className="btn-icon press link-btn" to="/">Go to the app</Link>
          </div>
        </section>
        <PrivacyFooter />
      </>
    )
  }
  if (state.kind === 'invalid') {
    return (
      <>
        <section className="glass-hero signin">
          <Brand />
          <p className="error form-error join-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{state.message}</span></p>
          <div className="signin-actions">
            <RequestInvite />
            <Link className="btn-icon press link-btn secondary" to="/">Go to the app</Link>
          </div>
        </section>
        <PrivacyFooter />
      </>
    )
  }

  const p = state.preview
  return (
    <>
      <section className="glass-hero signin join">
        <Brand />
        <p className="join-eyebrow">You have been invited to join</p>
        <div className="invitee surface">
          <Icon name="user" size={28} />
          <div>
            <strong>Hi {p.first_name} {p.surname_initial}.</strong>
            <span className="muted">Door {p.house_no}</span>
          </div>
        </div>
        <p className="muted">Is this you? Choose how you would like to sign in.</p>

        {state.signedIn ? (
          <div className="signin-actions">
            <button className="btn-icon press" onClick={redeemHere}><Icon name="log-in" size={20} />Yes, this is me</button>
          </div>
        ) : (
          <div className="signin-actions join-choices">
            {siteKey ? (
              <>
                <div className="join-choice">
                  <button className="btn-icon press" onClick={phoneOnly} disabled={busy}>
                    <Icon name="phone" size={20} />{busy ? 'Checking…' : 'Just this phone'}
                  </button>
                  <p className="join-hint">No account needed. You stay signed in on this phone only.</p>
                </div>
                <div className="or-divider" aria-hidden="true"><span>or</span></div>
              </>
            ) : (
              <p className="join-hint">“Just this phone” sign-in is not available right now.</p>
            )}
            <div className="join-choice">
              <button className={`btn-icon press${siteKey ? ' secondary' : ''}`} onClick={google} disabled={busy}>
                <Icon name="log-in" size={20} />Continue with Google
              </button>
              <p className="join-hint">Works on any device and keeps you signed in.</p>
              {siteKey && onIphone && <p className="join-hint">Planning to add the app to your home screen? Choose Google instead, because an iPhone home-screen app does not share this sign-in.</p>}
            </div>
          </div>
        )}

        <div ref={widget} className="captcha-slot" />
        {error && <p className="error form-error join-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
        <p className="join-hint join-foot"><Icon name="lock" size={14} /> Your invite is personal and works once. Not you? Ask the committee for a new one.</p>
      </section>
      <PrivacyFooter />
    </>
  )
}
