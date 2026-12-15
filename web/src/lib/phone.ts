/** Digits only, at most three: an age field must never hold letters. */
export const cleanAge = (s: string): string => s.replace(/\D/g, '').slice(0, 3)

/**
 * An Indian mobile number as ten digits, or null if it is not one. Accepts spaces, dashes, a leading +91, 91 or 0.
 * The first digit must be 6 to 9, as every mobile number is.
 */
export function normalizeMobile(s: string): string | null {
  let d = s.replace(/\D/g, '')
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2)
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
  return /^[6-9]\d{9}$/.test(d) ? d : null
}
