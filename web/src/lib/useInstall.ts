import { useCallback, useEffect, useState } from 'react'
import { installAdvice, type Advice } from './pwa'

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

const SEEN = 'rwa-app-installed'
const DISMISSED = 'rwa-install-banner-dismissed'
const DISMISS_DAYS = 14

// These are UX hints only (never resident data). Storage can be blocked, so every access is guarded.
function read(key: string): string | null { try { return localStorage.getItem(key) } catch { return null } }
function write(key: string, value: string) { try { localStorage.setItem(key, value) } catch { /* ignore */ } }

function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  const nav = navigator as Navigator & { standalone?: boolean }
  return window.matchMedia?.('(display-mode: standalone)').matches === true || nav.standalone === true
}

// beforeinstallprompt fires once, early. Capture it at import time so a component mounting later still gets it.
let deferred: PromptEvent | null = null
const subscribers = new Set<() => void>()
const notify = () => subscribers.forEach((f) => f())
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as PromptEvent; notify() })
  window.addEventListener('appinstalled', () => { write(SEEN, '1'); deferred = null; notify() })
  if (isStandalone()) write(SEEN, '1')
}

export function dismissedRecently(now = Date.now()): boolean {
  const t = Number(read(DISMISSED))
  return Number.isFinite(t) && t > 0 && now - t < DISMISS_DAYS * 86_400_000
}

export function useInstall(): { advice: Advice; standalone: boolean; canPrompt: boolean; install: () => Promise<void>; dismissBanner: () => void; bannerDismissed: boolean } {
  const [, force] = useState(0)
  const [bannerDismissed, setBannerDismissed] = useState(() => dismissedRecently())

  useEffect(() => {
    const f = () => force((n) => n + 1)
    subscribers.add(f)
    const mq = window.matchMedia?.('(display-mode: standalone)')
    mq?.addEventListener?.('change', f)
    return () => { subscribers.delete(f); mq?.removeEventListener?.('change', f) }
  }, [])

  const standalone = isStandalone()
  const advice = installAdvice({
    ua: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
    standalone,
    canPrompt: deferred !== null,
    installedBefore: read(SEEN) === '1',
  })

  const install = useCallback(async () => {
    const e = deferred
    if (!e) return
    await e.prompt()
    const choice = await e.userChoice
    deferred = null
    if (choice.outcome === 'accepted') write(SEEN, '1')
    notify()
  }, [])

  const dismissBanner = useCallback(() => { write(DISMISSED, String(Date.now())); setBannerDismissed(true) }, [])

  return { advice, standalone, canPrompt: deferred !== null, install, dismissBanner, bannerDismissed }
}
