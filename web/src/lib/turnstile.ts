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
      s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('Turnstile did not initialise')))
      s.onerror = () => { loading = null; reject(new Error('Could not load the human check')) }
      document.head.appendChild(s)
    })
  }
  return loading
}

export async function getTurnstileToken(siteKey: string, container: HTMLElement): Promise<string> {
  const api = await load()
  return new Promise<string>((resolve, reject) => {
    const id = api.render(container, {
      sitekey: siteKey,
      appearance: 'interaction-only',
      callback: (token: string) => { resolve(token); setTimeout(() => api.remove(id), 0) },
      'error-callback': () => reject(new Error('The human check failed. Please try again.')),
      'expired-callback': () => reject(new Error('The human check expired. Please try again.')),
      'timeout-callback': () => reject(new Error('The human check timed out. Please try again.')),
    })
  })
}
