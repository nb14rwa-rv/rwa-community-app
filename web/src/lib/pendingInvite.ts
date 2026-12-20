import { parseInviteToken } from './invite.ts'

// Holds an invite token across the Google redirect (which lands on the site root) and is removed the
// moment it is read. localStorage, not localStorage: on iPhone the sign-in can come back in a new tab or
// browsing context, where localStorage is empty and the invite was silently lost (door 103, 2026-12-19).
// The 10-minute limit below keeps a stale token from lingering.
const KEY = 'nb14.pendingInvite'
const MAX_AGE_MS = 10 * 60 * 1000

export function stashInvite(token: string, now: number = Date.now()): void {
  try { localStorage.setItem(KEY, JSON.stringify({ token, ts: now })) } catch { /* storage unavailable */ }
}

export function clearPendingInvite(): void {
  try { localStorage.removeItem(KEY) } catch { /* ignore */ }
}

export function takePendingInvite(now: number = Date.now()): string | null {
  try {
    const raw = localStorage.getItem(KEY)
    localStorage.removeItem(KEY)
    if (raw === null) return null
    const v = JSON.parse(raw) as { token?: unknown; ts?: unknown }
    if (typeof v.token !== 'string' || typeof v.ts !== 'number') return null
    if (now - v.ts > MAX_AGE_MS || v.ts > now + 60_000) return null
    return parseInviteToken(v.token)
  } catch {
    return null
  }
}
