// Minimal Cloudflare Turnstile loader. No CSP is configured in this repo, so the script needs no allow-listing.
type TurnstileApi = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string
  remove: (id: string) => void
}
declare global { interface Window { turnstile?: TurnstileApi } }

const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
let loading: Promise<TurnstileApi> | null = null

function load(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  if (!loading) {
    loading = new Promise<TurnstileApi>((resolve, reject) => {
      const s = document.createElement('script')
      s.src = SRC
      s.async = true
      // On any failure forget the cached promise and the script tag, so the next attempt loads afresh.
      const fail = (msg: string) => { loading = null; s.remove(); reject(new Error(msg)) }
      s.onload = () => (window.turnstile ? resolve(window.turnstile) : fail('Turnstile did not initialise'))
      s.onerror = () => fail('Could not load the human check')
      document.head.appendChild(s)
    })
  }
  return loading
}

export type TurnstileRun = { token: Promise<string>; cancel: () => void }

/**
 * Render one widget and settle once. The widget is removed after every outcome (token, error, expiry,
 * timeout) and on cancel(); cancel() is safe to call more than once and after the token arrived.
 */
export function runWidget(api: TurnstileApi, siteKey: string, container: HTMLElement): TurnstileRun {
  let id: string | null = null
  let settled = false
  let resolveFn!: (t: string) => void
  let rejectFn!: (e: Error) => void
  const token = new Promise<string>((res, rej) => { resolveFn = res; rejectFn = rej })
  const remove = () => {
    if (id === null) return
    const w = id
    id = null
    try { api.remove(w) } catch { /* already gone */ }
  }
  const settle = (fn: () => void) => {
    if (settled) return
    settled = true
    fn()
    setTimeout(remove, 0)  // not inside Turnstile's own callback
  }
  id = api.render(container, {
    sitekey: siteKey,
    appearance: 'interaction-only',
    callback: (t: string) => settle(() => resolveFn(t)),
    'error-callback': () => settle(() => rejectFn(new Error('The human check failed. Please try again.'))),
    'expired-callback': () => settle(() => rejectFn(new Error('The human check expired. Please try again.'))),
    'timeout-callback': () => settle(() => rejectFn(new Error('The human check timed out. Please try again.'))),
  })
  return {
    token,
    cancel: () => {
      if (!settled) { settled = true; rejectFn(new Error('The human check was cancelled.')) }
      remove()
    },
  }
}

/** Load Turnstile and run one widget. cancel() works before or after the script has loaded. */
export function getTurnstileToken(siteKey: string, container: HTMLElement): TurnstileRun {
  let cancelled = false
  let run: TurnstileRun | null = null
  const token = load().then((api) => {
    if (cancelled) throw new Error('The human check was cancelled.')
    run = runWidget(api, siteKey, container)
    return run.token
  })
  return { token, cancel: () => { cancelled = true; run?.cancel() } }
}
