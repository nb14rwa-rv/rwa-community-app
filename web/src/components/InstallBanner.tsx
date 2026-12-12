import { Link } from 'react-router-dom'
import { Icon } from './Icon'
import { useInstall } from '../lib/useInstall'

/** A one-line nudge to add the app to the home screen. Only when it can help: not installed, not an in-app browser. */
export default function InstallBanner() {
  const { advice, canPrompt, install, dismissBanner, bannerDismissed } = useInstall()
  if (bannerDismissed || (advice.kind !== 'prompt' && advice.kind !== 'steps')) return null
  return (
    <div className="card surface install-banner" role="region" aria-label="Add to home screen">
      <Icon name="qr-code" size={20} />
      <span>Add RWA to your home screen for one-tap access.</span>
      {canPrompt
        ? <button className="press" onClick={() => install()}>Install</button>
        : <Link className="install-link press" to="/install">Show me how</Link>}
      <button className="link press" onClick={dismissBanner} aria-label="Dismiss"><Icon name="x" size={16} /></button>
    </div>
  )
}
