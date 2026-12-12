import { parseInviteToken } from './invite.ts'

// The only sessionStorage use in the app. Holds an invite token across the Google
// redirect (which lands on the site root) and is removed the moment it is read.
const KEY = 'nb14.pendingInvite'
const MAX_AGE_MS = 10 * 60 * 1000

export function stashInvite(token: string, now: number = Date.now()): void {
  try { sessionStorage.setItem(KEY, JSON.stringify({ token, ts: now })) } catch { /* storage unavailable */ }
}

export function clearPendingInvite(): void {
  try { sessionStorage.removeItem(KEY) } catch { /* ignore */ }
}

export function takePendingInvite(now: number = Date.now()): string | null {
  try {
    const raw = sessionStorage.getItem(KEY)
    sessionStorage.removeItem(KEY)
    if (raw === null) return null
    const v = JSON.parse(raw) as { token?: unknown; ts?: unknown }
    if (typeof v.token !== 'string' || typeof v.ts !== 'number') return null
    if (now - v.ts > MAX_AGE_MS || v.ts > now + 60_000) return null
    return parseInviteToken(v.token)
  } catch {
    return null
  }
}
