import { Icon } from './Icon'
import { useInstall } from '../lib/useInstall'
import { detectPlatform } from '../lib/pwa'

const OS_NAME = { ios: 'iPhone / iPad', android: 'Android', mac: 'Mac', windows: 'Windows', linux: 'Linux', other: 'your device' } as const
const BROWSER_NAME = { safari: 'Safari', chrome: 'Chrome', edge: 'Edge', firefox: 'Firefox', samsung: 'Samsung Internet', opera: 'Opera', other: 'your browser' } as const

/** Install instructions for this device: one-tap install where the browser allows it, otherwise the exact steps. */
export default function InstallHelp() {
  const { advice, canPrompt, install } = useInstall()
  const p = detectPlatform(navigator.userAgent, navigator.platform, navigator.maxTouchPoints)
  return (
    <section className="install-help">
      <h2>{advice.title}</h2>
      <p className="muted install-for">
        {p.inApp
          ? `Opened inside ${p.inApp} on ${OS_NAME[p.os]}`
          : `Showing steps for ${OS_NAME[p.os]}${p.browser !== 'other' ? `, ${BROWSER_NAME[p.browser]}` : ''}`}
      </p>
      {advice.kind === 'prompt' && canPrompt && (
        <button className="btn-icon press" onClick={() => install()}><Icon name="log-in" size={20} />Install now</button>
      )}
      {advice.steps.length > 0 && (
        <ol className="install-steps">{advice.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
      )}
      {advice.note && <p className="install-note"><Icon name="triangle-alert" size={16} /><span>{advice.note}</span></p>}
    </section>
  )
}
