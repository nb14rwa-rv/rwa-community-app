export const CATEGORIES: { value: string; label: string }[] = [
  { value: 'doctor', label: 'Doctor' },
  { value: 'dentist', label: 'Dentist' },
  { value: 'physiotherapy', label: 'Physiotherapy' },
  { value: 'lawyer', label: 'Lawyer' },
  { value: 'chartered_accountant', label: 'Chartered accountant' },
  { value: 'software_it', label: 'Software / IT' },
  { value: 'architect_civil', label: 'Architect / civil' },
  { value: 'interior_design', label: 'Interior design' },
  { value: 'electrician', label: 'Electrician' },
  { value: 'plumber', label: 'Plumber' },
  { value: 'carpenter', label: 'Carpenter' },
  { value: 'painter', label: 'Painter' },
  { value: 'mechanic', label: 'Mechanic' },
  { value: 'appliance_repair', label: 'Appliance repair' },
  { value: 'photographer', label: 'Photographer' },
  { value: 'tutor', label: 'Tutor' },
  { value: 'yoga_fitness', label: 'Yoga / fitness' },
  { value: 'beautician', label: 'Beautician' },
  { value: 'catering_food', label: 'Catering / food' },
  { value: 'event_planning', label: 'Event planning' },
  { value: 'real_estate', label: 'Real estate' },
  { value: 'insurance_finance', label: 'Insurance / finance' },
  { value: 'transport', label: 'Transport' },
  { value: 'pet_care', label: 'Pet care' },
  { value: 'travel_courier', label: 'Travel / courier' },
  { value: 'store_supermarket', label: 'Store / supermarket' },
  { value: 'academy_classes', label: 'Academy / classes' },
  { value: 'astrology', label: 'Astrology' },
  { value: 'building_materials', label: 'Building materials' },
  { value: 'other', label: 'Other' },
]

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
  category: string; business_name: string; description: string; address: string; door_no: string
  contact_phone: string; website: string
}

export const ASSOCIATION_WHATSAPP = '919731344233'

export function categoryLabel(value: string): string {
  return CATEGORIES.find((c) => c.value === value)?.label ?? value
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

/** One entry per category, in CATEGORIES order (empty ones included), rows sorted by name. Unknown categories go to other. */
export function groupByCategory(rows: Service[]): { category: string; label: string; items: Service[] }[] {
  const known = new Set(CATEGORIES.map((c) => c.value))
  return CATEGORIES.map((c) => ({
    category: c.value,
    label: c.label,
    items: rows
      .filter((r) => (known.has(r.category) ? r.category : 'other') === c.value)
      .sort((a, b) => a.business_name.localeCompare(b.business_name, undefined, { sensitivity: 'base' })),
  }))
}

/** Mirrors save_listing's rules so the form can explain a problem before the server does. */
export function validateListing(f: ListingForm, { isAdmin }: { isAdmin: boolean }): string | null {
  if (!CATEGORIES.some((c) => c.value === f.category)) return 'Choose what you do.'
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
  if (door && (/\s/.test(door) || door.length > 12)) return 'Enter the door number without spaces, for example 91A.'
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
