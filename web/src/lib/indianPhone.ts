export type ParsedPhone = { national: string; landline: boolean }

/**
 * Reads an Indian number written the usual ways (10 digits, +91, 0091, a trunk 0 as in 080 2345 6789).
 * `national` is the 10 digits without country code or trunk 0. `landline` is true for a trunk 0 or a first digit
 * other than 6 to 9. A 10 digit number starting 6 to 9 is assumed to be a mobile. Null when it cannot be read.
 */
export function parseIndianPhone(raw: string): ParsedPhone | null {
  let d = raw.replace(/\D/g, '').replace(/^00/, '')
  let trunk = false
  if (d.length >= 12 && d.startsWith('91')) d = d.slice(2)
  if (d.length === 11 && d.startsWith('0')) { d = d.slice(1); trunk = true }
  if (d.length !== 10) return null
  return { national: d, landline: trunk || !/^[6-9]/.test(d) }
}
