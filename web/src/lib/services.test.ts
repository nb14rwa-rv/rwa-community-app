import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  validateListing, businessInitial, callHref, whatsappHref, displayPhone, categoryLabel, NEW_CATEGORY,
  groupByCategory, directionsHref, associationWhatsappHref, type Service, type Category,
} from './services.ts'

const ok = {
  category: 'electrician', business_name: 'Sri Electric', description: 'Wiring and repairs', address: '1st Cross, NGEF',
  door_no: '91A', contact_phone: '98765 43210', website: '', new_category: '',
}
const res = { isAdmin: false }
const admin = { isAdmin: true }

function svc(over: Partial<Service>): Service {
  return {
    id: 'x', person_id: null, category: 'other', business_name: 'B', description: null, service_area: null,
    address: null, door_no: null, contact_phone: null, website: null, owner_name: null, house_no: null,
    hidden: false, status: 'approved', ...over,
  }
}

test('validateListing accepts a good resident listing and mirrors the server rules', () => {
  assert.equal(validateListing(ok, res), null)
  assert.match(validateListing({ ...ok, category: '' }, res) ?? '', /Choose/)
  assert.match(validateListing({ ...ok, business_name: 'X' }, res) ?? '', /2 to 80/)
  assert.match(validateListing({ ...ok, description: 'x'.repeat(301) }, res) ?? '', /300/)
  assert.match(validateListing({ ...ok, contact_phone: '12345' }, res) ?? '', /valid contact/)
  assert.equal(validateListing({ ...ok, contact_phone: '+91 98765 43210' }, res), null)
  assert.match(validateListing({ ...ok, website: 'www.x.in' }, res) ?? '', /http/)
  assert.equal(validateListing({ ...ok, website: 'https://x.in' }, res), null)
})

test('residents must give address, door and phone; admins only name and category', () => {
  assert.match(validateListing({ ...ok, address: '' }, res) ?? '', /address/)
  assert.match(validateListing({ ...ok, door_no: '' }, res) ?? '', /door/i)
  assert.match(validateListing({ ...ok, contact_phone: '' }, res) ?? '', /contact number/i)
  assert.equal(validateListing({ ...ok, address: '', door_no: '', contact_phone: '', description: '' }, admin), null)
  assert.match(validateListing({ ...ok, address: '', door_no: '', contact_phone: '12', description: '' }, admin) ?? '', /valid contact/)
})

test('a door number may have inner spaces, dashes or lower case; only an over-long one is rejected', () => {
  assert.equal(validateListing({ ...ok, door_no: '91 a' }, res), null)
  assert.equal(validateListing({ ...ok, door_no: '13-1a' }, res), null)
  assert.equal(validateListing({ ...ok, door_no: ' 91a ' }, res), null)
  assert.match(validateListing({ ...ok, door_no: 'x'.repeat(17) }, res) ?? '', /door/i)
})

test('phone helpers normalise to a country code and tolerate a missing number', () => {
  assert.equal(callHref('98765 43210'), 'tel:+919876543210')
  assert.equal(whatsappHref('+91 98765 43210'), 'https://wa.me/919876543210')
  assert.equal(displayPhone('9876543210'), '+91 98765 43210')
  assert.equal(callHref(null), null)
  assert.equal(whatsappHref(null), null)
  assert.equal(displayPhone(null), '')
})

test('the association WhatsApp link is the committee number', () => {
  assert.equal(associationWhatsappHref(), 'https://wa.me/919731344233')
})

test('directionsHref builds a free Maps search link and is null without an address', () => {
  assert.equal(
    directionsHref({ business_name: 'A B', address: '1st Cross, NGEF' }),
    'https://www.google.com/maps/search/?api=1&query=A%20B%2C%201st%20Cross%2C%20NGEF')
  assert.equal(directionsHref({ business_name: 'A B', address: null }), null)
  assert.equal(directionsHref({ business_name: 'A B', address: '  ' }), null)
})

const cats: Category[] = [
  { slug: 'doctor', label: 'Doctor', status: 'approved' },
  { slug: 'plumber', label: 'Plumber', status: 'approved' },
  { slug: 'solar', label: 'Solar', status: 'approved' },
  { slug: 'other', label: 'Other', status: 'approved' },
  { slug: 'pet_taxi', label: 'Pet Taxi', status: 'pending' },
]

test('groupByCategory returns every approved category in order, empty ones included, other last, items sorted by name', () => {
  const rows = [svc({ id: '1', category: 'plumber', business_name: 'Zed' }), svc({ id: '2', category: 'plumber', business_name: 'Alpha' }),
    svc({ id: '3', category: 'other', business_name: 'M' })]
  const g = groupByCategory(rows, [cats[3], cats[0], cats[1], cats[2], cats[4]])
  assert.deepEqual(g.map((x) => x.category), ['doctor', 'plumber', 'solar', 'other'])
  assert.deepEqual(g.find((x) => x.category === 'plumber')?.items.map((s) => s.business_name), ['Alpha', 'Zed'])
  assert.equal(g.find((x) => x.category === 'doctor')?.items.length, 0)
  assert.equal(g.find((x) => x.category === 'doctor')?.label, 'Doctor')
})

test('a row in an unknown or still-pending category falls into other rather than vanishing', () => {
  const g = groupByCategory([svc({ category: 'zzz', business_name: 'Lost' }), svc({ id: '2', category: 'pet_taxi', business_name: 'Taxi Co' })], cats)
  assert.equal(g[g.length - 1].category, 'other')
  assert.deepEqual(g[g.length - 1].items.map((s) => s.business_name), ['Lost', 'Taxi Co'])
})

test('with no categories loaded yet, everything lands in a single other group', () => {
  const g = groupByCategory([svc({ business_name: 'A' })], [])
  assert.equal(g.length, 1)
  assert.equal(g[0].category, 'other')
  assert.equal(g[0].items.length, 1)
})

test('categoryLabel uses the loaded list and falls back to the raw value', () => {
  assert.equal(categoryLabel('solar', cats), 'Solar')
  assert.equal(categoryLabel('pet_taxi', cats), 'Pet Taxi')
  assert.equal(categoryLabel('unknown', cats), 'unknown')
})

test('choosing a new category needs a name of 2 to 40 characters', () => {
  assert.match(validateListing({ ...ok, category: NEW_CATEGORY, new_category: '' }, res) ?? '', /category name/i)
  assert.match(validateListing({ ...ok, category: NEW_CATEGORY, new_category: 'x' }, res) ?? '', /2 to 40/)
  assert.match(validateListing({ ...ok, category: NEW_CATEGORY, new_category: 'x'.repeat(41) }, res) ?? '', /2 to 40/)
  assert.equal(validateListing({ ...ok, category: NEW_CATEGORY, new_category: 'Pet Taxi' }, res), null)
})

test('a landline with a trunk 0 gets the right call link and no WhatsApp', () => {
  assert.equal(callHref('080 2345 6789'), 'tel:+918023456789')
  assert.equal(whatsappHref('080 2345 6789'), null)
  assert.equal(displayPhone('080 2345 6789'), '080 2345 6789')
})

test('a number we cannot read still gets a call link as typed and no WhatsApp', () => {
  assert.equal(callHref('12345'), 'tel:12345')
  assert.equal(whatsappHref('12345'), null)
  assert.equal(displayPhone('12345'), '12345')
})

test('businessInitial is the first letter or digit, upper-cased, skipping symbols and spaces', () => {
  assert.equal(businessInitial('Ramesh Plumbing Works'), 'R')
  assert.equal(businessInitial('  \u201cnandini\u201d milk'), 'N')
  assert.equal(businessInitial('3 Star Tailors'), '3')
  assert.equal(businessInitial('\u0CB6\u0CCD\u0CB0\u0CC0 Stores'), '\u0CB6')
  assert.equal(businessInitial('***'), '\u2022')
  assert.equal(businessInitial(''), '\u2022')
})
