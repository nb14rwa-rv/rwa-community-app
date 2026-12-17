import { useEffect, useState } from 'react'
import { Icon } from './Icon'
import BottomSheet from './BottomSheet'
import './fab.css'

export const COMPLAINT_URL = 'https://bbmp.sahaaya.in/login'
/** A framed page that never reports loading in this long is treated as blocked. */
const LOAD_TIMEOUT_MS = 12000

/** iPhone/iPad Safari cannot show BBMP's bad certificate inside a frame, so there the page opens in its own tab. */
const IS_IOS = typeof navigator !== 'undefined'
  && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))

/** Floating button for citizens to file a BBMP Sahaaya complaint without leaving the app: the site opens in a sheet. */
export default function ComplaintFab() {
  const [open, setOpen] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [slow, setSlow] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!open || IS_IOS) return
    const t = setTimeout(() => setSlow(true), LOAD_TIMEOUT_MS)
    return () => clearTimeout(t)
  }, [open, attempt])

  const show = () => { setLoaded(false); setSlow(false); setAttempt((n) => n + 1); setOpen(true) }
  const retry = () => { setLoaded(false); setSlow(false); setAttempt((n) => n + 1) }

  return (
    <>
      <button type="button" className="complaint-fab press" onClick={show} aria-label="Register a complaint with BBMP">
        <Icon name="triangle-alert" size={28} />
      </button>
      <BottomSheet open={open} title="Register a complaint" onClose={() => setOpen(false)}>
        {IS_IOS ? (
          <div className="complaint-body">
            <div className="card">
              <p><strong>BBMP Sahaaya opens in Safari.</strong> Its website has a certificate problem that blocks it inside this app. If Safari shows a warning, tap Show Details, then visit this website.</p>
              <a className="btn-link press" href={COMPLAINT_URL} target="_blank" rel="noopener noreferrer"><Icon name="external-link" size={18} />Open BBMP Sahaaya</a>
            </div>
            <p className="muted complaint-note">This is the BBMP Sahaaya site, not run by the RWA.</p>
          </div>
        ) : (
        <div className="complaint-body">
          {!loaded && !slow && <p className="muted" role="status">Loading BBMP Sahaaya…</p>}
          {slow && !loaded && (
            <div className="card" role="alert">
              <p><strong>The complaint page is not opening here.</strong> Some sites do not allow being shown inside another app, or the connection is slow.</p>
              <div className="row">
                <button type="button" className="secondary press" onClick={retry}><Icon name="refresh-cw" size={18} />Try again</button>
                <a className="btn-link press" href={COMPLAINT_URL} target="_blank" rel="noopener noreferrer"><Icon name="external-link" size={18} />Open in browser</a>
              </div>
            </div>
          )}
          <iframe key={attempt} className="complaint-frame" title="BBMP Sahaaya complaints" src={COMPLAINT_URL}
            referrerPolicy="no-referrer" sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-popups-to-escape-sandbox" onLoad={() => setLoaded(true)} hidden={slow && !loaded} />
          <p className="muted complaint-note">
            This is the BBMP Sahaaya site, not run by the RWA. Page blank or stuck?{' '}
            <a href={COMPLAINT_URL} target="_blank" rel="noopener noreferrer">Open it in your browser</a>.
          </p>
        </div>
        )}
      </BottomSheet>
    </>
  )
}
