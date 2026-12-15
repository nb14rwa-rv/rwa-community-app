import { parseIndianPhone } from './indianPhone.ts'
const RELATIVE_LABEL: Record<string, string> = {
  Father: "Father's name",
  Husband: "Husband's name",
  Mother: "Mother's name",
  Other: 'Other relative',
}

/** "32 F", "32", "F", or null when neither is present. */
export function ageGenderText(age: number | null, gender: string | null): string | null {
  const g = gender?.trim() ?? ''
  const parts = [age == null ? '' : String(age), g].filter((p) => p !== '')
  return parts.length ? parts.join(' ') : null
}

/** "Husband's name: X" using the roll's wording; null when there is no name. */
export function relativeText(type: string | null, name: string | null): string | null {
  const n = name?.trim() ?? ''
  if (n === '') return null
  const label = (type && RELATIVE_LABEL[type]) || 'Relative'
  return `${label}: ${n}`
}

/** tel: link target with whitespace removed. */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/\s+/g, '')}`
}

/** wa.me chat link for an Indian mobile number, or null for a landline or a number that cannot be read. */
export function whatsappChatUrl(phone: string): string | null {
  const p = parseIndianPhone(phone)
  return p && !p.landline ? `https://wa.me/91${p.national}` : null
}
