/** A directory category, loaded from the database (see useCategories). Pending ones are only visible to admins. */
export type Category = { slug: string; label: string; status: 'approved' | 'pending' }

/** The category select's value for "suggest / add a new category" (the name goes in new_category). */
export const NEW_CATEGORY = '__new__'

export type ListingStatus = 'pending' | 'approved' | 'rejected'
export type Listing = {
  id: string
  category: string
  business_name: string
  description: string | null
  service_area: string | null
  address: string | null
  door_no: string | null
  contact_phone: string | null
  website: string | null
  hidden: boolean
  status: ListingStatus
}
export type Service = Listing & { person_id: string | null; owner_name: string | null; house_no: string | null }
export type ListingForm = {
  category: string; new_category: string; business_name: string; description: string; address: string
  door_no: string; contact_phone: string; website: string
}

export const ASSOCIATION_WHATSAPP = '919731344233'

export function categoryLabel(value: string, categories: Category[]): string {
  return categories.find((c) => c.slug === value)?.label ?? value
}

function phoneDigits(phone: string): string {
  const d = phone.replace(/\D/g, '')
  return d.length === 10 ? `91${d}` : d
}
export const callHref = (phone: string | null): string | null => (phone ? `tel:+${phoneDigits(phone)}` : null)
export const whatsappHref = (phone: string | null): string | null => (phone ? `https://wa.me/${phoneDigits(phone)}` : null)
export const associationWhatsappHref = (): string => `https://wa.me/${ASSOCIATION_WHATSAPP}`
export function displayPhone(phone: string | null): string {
  if (!phone) return ''
  const d = phoneDigits(phone)
  return d.startsWith('91') && d.length === 12 ? `+91 ${d.slice(2, 7)} ${d.slice(7)}` : `+${d}`
}

/** A free Google Maps search link (no API key). Null when there is no address to search. */
export function directionsHref(s: { business_name: string; address: string | null }): string | null {
  const address = s.address?.trim()
  if (!address) return null
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.business_name}, ${address}`)}`
}

/**
 * One entry per approved category, in the given order with other last (empty ones included), rows sorted by name.
 * A row in an unknown or still-pending category goes to other so it never vanishes.
 */
export function groupByCategory(rows: Service[], categories: Category[]): { category: string; label: string; items: Service[] }[] {
  const approved = categories.filter((c) => c.status === 'approved')
  const ordered = [...approved.filter((c) => c.slug !== 'other'), approved.find((c) => c.slug === 'other') ?? { slug: 'other', label: 'Other', status: 'approved' as const }]
  const known = new Set(ordered.map((c) => c.slug))
  return ordered.map((c) => ({
    category: c.slug,
    label: c.label,
    items: rows
      .filter((r) => (known.has(r.category) ? r.category : 'other') === c.slug)
      .sort((x, y) => x.business_name.localeCompare(y.business_name, undefined, { sensitivity: 'base' })),
  }))
}

/** Mirrors save_listing's rules so the form can explain a problem before the server does. */
export function validateListing(f: ListingForm, { isAdmin }: { isAdmin: boolean }): string | null {
  if (!f.category) return 'Choose what you do.'
  if (f.category === NEW_CATEGORY) {
    const n = f.new_category.trim()
    if (!n) return 'Enter the category name.'
    if (n.length < 2 || n.length > 40) return 'The category name must be 2 to 40 characters.'
  }
  const name = f.business_name.trim()
  if (name.length < 2 || name.length > 80) return 'The business name must be 2 to 80 characters.'
  const d = f.description.trim()
  if (d && d.length < 5) return 'Describe what you offer in a few words.'
  if (d.length > 300) return 'The description is limited to 300 characters.'
  const address = f.address.trim()
  if (!address && !isAdmin) return 'Enter the business address.'
  if (address.length > 200) return 'The address is limited to 200 characters.'
  const door = f.door_no.trim()
  if (!door && !isAdmin) return 'Enter your door number.'
  if (door.length > 16) return 'That door number is too long.'
  const phone = f.contact_phone.trim()
  if (!phone && !isAdmin) return 'Enter a contact number.'
  if (phone) {
    const digits = phone.replace(/\D/g, '')
    const full = digits.length === 10 ? `91${digits}` : digits
    if (!/^\d{10,13}$/.test(full)) return 'Enter a valid contact phone number.'
  }
  const site = f.website.trim()
  if (site && !/^https?:\/\//i.test(site)) return 'The website must start with http:// or https://.'
  return null
}
