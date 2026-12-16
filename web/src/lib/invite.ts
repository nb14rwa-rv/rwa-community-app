import { adminInviteLink } from './adminLink.ts'

const TOKEN_CHARS = /^[A-Za-z0-9_-]+$/
const MIN_LEN = 20
const MAX_LEN = 24

/** Extract an invite token from a bare token, `#token` or a pasted URL. Never throws. */
export function parseInviteToken(input: string): string | null {
  let s: string
  try {
    s = String(input).trim()
  } catch {
    return null
  }
  if (s.length === 0 || s.length > 2000) return null
  const hash = s.lastIndexOf('#')
  let candidate: string
  if (hash >= 0) {
    // Token is the leading run of token characters after the fragment marker.
    candidate = /^[A-Za-z0-9_-]*/.exec(s.slice(hash + 1))![0]
  } else {
    candidate = s.replace(/[.,;:!?)\]}"']+$/, '')
    if (!TOKEN_CHARS.test(candidate)) return null
  }
  return candidate.length >= MIN_LEN && candidate.length <= MAX_LEN ? candidate : null
}

export function inviteUrl(origin: string, token: string): string {
  return `${origin}/join#${token}`
}

export function inviteMessage(o: { firstName: string; url: string; channel: 'link' | 'qr' }): string {
  if (o.channel !== 'link') throw new Error('inviteMessage is only for the link channel')
  return `Hi ${o.firstName}, here is your link to join the Nagarabhavi 2nd Stage 14th Block RWA app: ${o.url}\nIt is for single use and expires soon, so please open it yourself and do not forward it.`
}

export function expiryLabel(expiresAt: string, now: Date = new Date()): string {
  const ms = new Date(expiresAt).getTime() - now.getTime()
  if (!(ms > 0)) return 'expired'
  const minutes = Math.floor(ms / 60000)
  const hours = Math.floor(minutes / 60)
  const days = Math.floor(hours / 24)
  const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`
  if (days >= 1) return `expires in ${plural(days, 'day')}`
  if (hours >= 1) return `expires in ${plural(hours, 'hour')}`
  return `expires in ${plural(Math.max(minutes, 1), 'minute')}`
}

/**
 * WhatsApp link with the text pre-filled; the admin picks the chat (no phone number is stored for invites).
 * wa.me works everywhere: the phone app opens directly, and on a computer WhatsApp offers the desktop app or WhatsApp Web.
 */
export function whatsAppShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`
}

export function supportWhatsAppUrl(number: string | undefined, text: string): string | null {
  if (!number) return null
  let digits = number.replace(/\D/g, '')
  if (!digits) return null
  if (digits.length === 10) digits = '91' + digits
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
}

export const SUPPORT_MESSAGE = 'Hi, I need my invite link for the NB 14th Block RWA app. House number: '

/** The message a person sends to ask for an invite. Door is required; name and mobile are optional. */
export function inviteRequestMessage(o: { name?: string; door: string; mobile?: string; origin?: string }): string {
  const clean = (v: string | undefined) => (v ?? '').replace(/\s+/g, ' ').trim()
  const lines = ['Hi, I need my invite link for the NB 14th Block RWA app.']
  if (clean(o.name)) lines.push(`Name: ${clean(o.name)}`)
  lines.push(`Door number: ${clean(o.door)}`)
  if (clean(o.mobile)) lines.push(`Mobile: ${clean(o.mobile)}`)
  // For the admin who receives it: one tap opens the Invites screen for this door.
  if (o.origin) lines.push(`Admin: ${adminInviteLink(o.origin, { door: o.door, name: o.name, mobile: o.mobile })}`)
  return lines.join('\n')
}

export function validateInviteRequest(o: { door: string; mobile: string }): string | null {
  const door = o.door.trim()
  if (!door) return 'Enter your door number.'
  if (door.length > 20) return 'That door number looks too long.'
  const m = o.mobile.replace(/\D/g, '')
  if (m && !/^(91)?\d{10}$/.test(m)) return 'Enter a 10-digit mobile number, or leave it empty.'
  return null
}

/** First message when a signed-in resident taps the WhatsApp button. Empty when nothing is known about them. */
export function chatPrefill(o: { name?: string | null; door?: string | null; mobile?: string | null }): string {
  const clean = (v: string | null | undefined) => (v ?? '').replace(/\s+/g, ' ').trim()
  const lines: string[] = []
  if (clean(o.name)) lines.push(`Name: ${clean(o.name)}`)
  if (clean(o.door)) lines.push(`Door number: ${clean(o.door)}`)
  if (clean(o.mobile)) lines.push(`Mobile: ${clean(o.mobile)}`)
  return lines.length ? ['Hi, this is from the NB 14th Block RWA app.', ...lines].join('\n') : ''
}
