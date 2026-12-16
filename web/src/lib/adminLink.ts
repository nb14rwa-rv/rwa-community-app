// The "Admin:" link in an invite request opens the admin Invites screen with the requester's details filled in.
// The name and mobile are display only; nothing here is stored beyond the sign-in redirect.

export type AdminInvite = { door: string; name: string; mobile: string }

const clean = (v: string | null | undefined, max: number) => (v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

export function adminInviteLink(origin: string, o: { door: string; name?: string; mobile?: string }): string {
  const p = new URLSearchParams({ invite: clean(o.door, 20) })
  const name = clean(o.name, 80)
  const mobile = (o.mobile ?? '').replace(/\D/g, '').slice(0, 13)
  if (name) p.set('name', name)
  if (mobile) p.set('mobile', mobile)
  return `${origin}/admin?${p.toString().replace(/\+/g, '%20')}`
}

/** Read the request details from a query string. A link without a door is not an invite request. */
export function parseAdminInvite(search: string): AdminInvite | null {
  const p = new URLSearchParams(search)
  const door = clean(p.get('invite'), 20)
  if (!door) return null
  const mobile = (p.get('mobile') ?? '').replace(/\D/g, '')
  return { door, name: clean(p.get('name'), 80), mobile: /^(91)?\d{10}$/.test(mobile) ? mobile : '' }
}

// Holds the target across the Google redirect (which lands on the site root). Same pattern as pendingInvite.ts.
const KEY = 'nb14.adminTarget'
const MAX_AGE_MS = 10 * 60 * 1000

export function stashAdminTarget(pathname: string, search: string, now: number = Date.now()): void {
  if (pathname !== '/admin') return
  try { sessionStorage.setItem(KEY, JSON.stringify({ target: pathname + search, ts: now })) } catch { /* storage unavailable */ }
}

export function takeAdminTarget(now: number = Date.now()): string | null {
  try {
    const raw = sessionStorage.getItem(KEY)
    sessionStorage.removeItem(KEY)
    if (raw === null) return null
    const v = JSON.parse(raw) as { target?: unknown; ts?: unknown }
    if (typeof v.target !== 'string' || typeof v.ts !== 'number') return null
    if (now - v.ts > MAX_AGE_MS || v.ts > now + 60_000) return null
    return v.target === '/admin' || v.target.startsWith('/admin?') ? v.target : null
  } catch {
    return null
  }
}
