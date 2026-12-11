import { useState } from 'react'
import { Icon } from './Icon'
import type { IconName } from './iconData.ts'
import './statemessage.css'

type Kind = 'error' | 'offline' | 'empty' | 'nomatch'

const ICONS: Record<Kind, IconName> = {
  error: 'triangle-alert',
  offline: 'wifi-off',
  empty: 'inbox',
  nomatch: 'search-x',
}

export default function StateMessage({ kind, message, onRetry }: { kind: Kind; message: string; onRetry?: () => void | Promise<unknown> }) {
  const [retrying, setRetrying] = useState(false)
  const urgent = kind === 'error' || kind === 'offline'

  const handleRetry = () => {
    if (!onRetry) return
    setRetrying(true)
    let result: unknown
    try {
      result = onRetry()
    } catch (e) {
      setRetrying(false)
      throw e
    }
    if (result && typeof (result as Promise<unknown>).then === 'function') {
      const done = () => setRetrying(false)
      ;(result as Promise<unknown>).then(done, done)
    } else {
      setRetrying(false)
    }
  }

  return (
    <div className={`state-message state-${kind}`} role={urgent ? 'alert' : 'status'}>
      <Icon name={ICONS[kind]} size={28} className="state-icon" />
      <p>{message}</p>
      {onRetry && (
        <button type="button" className="state-retry" onClick={handleRetry} disabled={retrying} aria-busy={retrying}>
          <Icon name="refresh-cw" size={18} className={retrying ? 'icon-spin' : undefined} />
          Retry
        </button>
      )}
    </div>
  )
}
