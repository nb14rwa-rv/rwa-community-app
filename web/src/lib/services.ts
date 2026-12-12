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
  { value: 'other', label: 'Other' },
]

export type Listing = {
  id: string
  category: string
  business_name: string
  description: string
  service_area: string | null
  contact_phone: string
  hidden: boolean
}
export type Service = Listing & { person_id: string; owner_name: string; house_no: string | null }
export type ListingForm = { category: string; business_name: string; description: string; service_area: string; contact_phone: string }

export function categoryLabel(value: string): string {
  return CATEGORIES.find((c) => c.value === value)?.label ?? value
}

/** Mirrors save_listing's rules so the form can explain a problem before the server does. */
export function validateListing(f: ListingForm): string | null {
  if (!CATEGORIES.some((c) => c.value === f.category)) return 'Choose what you do.'
  const name = f.business_name.trim()
  if (name.length < 2 || name.length > 80) return 'The business name must be 2 to 80 characters.'
  const d = f.description.trim()
  if (d.length < 5) return 'Describe what you offer in a few words.'
  if (d.length > 300) return 'The description is limited to 300 characters.'
  if (f.service_area.trim().length > 100) return 'The service area is limited to 100 characters.'
  const digits = f.contact_phone.replace(/\D/g, '')
  const full = digits.length === 10 ? `91${digits}` : digits
  if (!/^\d{10,13}$/.test(full)) return 'Enter a valid contact phone number.'
  return null
}

function phoneDigits(phone: string): string {
  const d = phone.replace(/\D/g, '')
  return d.length === 10 ? `91${d}` : d
}
export const callHref = (phone: string): string => `tel:+${phoneDigits(phone)}`
export const whatsappHref = (phone: string): string => `https://wa.me/${phoneDigits(phone)}`
export function displayPhone(phone: string): string {
  const d = phoneDigits(phone)
  return d.startsWith('91') && d.length === 12 ? `+91 ${d.slice(2, 7)} ${d.slice(7)}` : `+${d}`
}
