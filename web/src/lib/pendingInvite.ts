import { parseInviteToken } from './invite.ts'

// The only sessionStorage use in the app. Holds an invite token across the Google
// redirect (which lands on the site root) and is removed the moment it is read.
const KEY = 'nb14.pendingInvite'

export function stashInvite(token: string): void {
  try { sessionStorage.setItem(KEY, token) } catch { /* storage unavailable */ }
}

export function takePendingInvite(): string | null {
  try {
    const raw = sessionStorage.getItem(KEY)
    sessionStorage.removeItem(KEY)
    return raw === null ? null : parseInviteToken(raw)
  } catch {
    return null
  }
}
