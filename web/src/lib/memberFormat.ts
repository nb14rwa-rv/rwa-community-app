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

/** wa.me chat link for an Indian mobile number (10 digits, or with 91 in front), or null when it cannot be a mobile. */
export function whatsappChatUrl(phone: string): string | null {
  let digits = phone.replace(/\D/g, '')
  if (digits.length === 10) digits = '91' + digits
  return /^91[6-9]\d{9}$/.test(digits) ? `https://wa.me/${digits}` : null
}
