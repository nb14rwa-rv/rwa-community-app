import { normalizeMobile } from './phone.ts'

/** What the server tells us about one person's number (`phone_status`). `number` is the full number only for the person or an admin. */
export type PhoneInfo = {
  has_number: boolean
  number: string | null
  last4: string | null
  confirmed_at: string | null
  can_edit: boolean
}

/** What to do with the mobile box on a form once the main action has succeeded. */
export type PhoneEntry = { kind: 'skip' } | { kind: 'save'; mobile: string } | { kind: 'invalid' }

export const INVALID_MOBILE_NOTE = 'The mobile number was not saved: enter 10 digits starting with 6, 7, 8 or 9.'

/** A blank or unchanged box never writes, and never erases a number: removing one stays in the member's Edit form. */
export function resolvePhoneEntry(info: PhoneInfo | null, typed: string): PhoneEntry {
  if (!info || !info.can_edit) return { kind: 'skip' }
  if (typed.trim() === '') return { kind: 'skip' }
  // Untouched prefill: whatever is on file (even a landline or an odd import) is left alone, not flagged.
  if (info.number !== null && typed.trim() === info.number.trim()) return { kind: 'skip' }
  const mobile = normalizeMobile(typed)
  if (mobile === null) return { kind: 'invalid' }
  if (info.number !== null && normalizeMobile(info.number) === mobile) return { kind: 'skip' }
  return { kind: 'save', mobile }
}
