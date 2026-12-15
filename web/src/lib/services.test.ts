import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  validateListing, callHref, whatsappHref, displayPhone, categoryLabel, CATEGORIES,
  groupByCategory, directionsHref, associationWhatsappHref, type Service,
} from './services.ts'

const ok = {
  category: 'electrician', business_name: 'Sri Electric', description: 'Wiring and repairs', address: '1st Cross, NGEF',
  door_no: '91A', contact_phone: '98765 43210', website: '',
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

test('groupByCategory returns every category in order, empty ones included, other last, items sorted by name', () => {
  const rows = [svc({ id: '1', category: 'plumber', business_name: 'Zed' }), svc({ id: '2', category: 'plumber', business_name: 'Alpha' }),
    svc({ id: '3', category: 'other', business_name: 'M' })]
  const g = groupByCategory(rows)
  assert.deepEqual(g.map((x) => x.category), CATEGORIES.map((c) => c.value))
  assert.equal(g[g.length - 1].category, 'other')
  assert.deepEqual(g.find((x) => x.category === 'plumber')?.items.map((s) => s.business_name), ['Alpha', 'Zed'])
  assert.equal(g.find((x) => x.category === 'doctor')?.items.length, 0)
  assert.equal(g.find((x) => x.category === 'doctor')?.label, 'Doctor')
})

test('an unknown category from the server falls into other rather than vanishing', () => {
  const g = groupByCategory([svc({ category: 'zzz', business_name: 'Lost' })])
  assert.equal(g[g.length - 1].items.length, 1)
})

test('every category has a unique value and a label, and the new ones exist', () => {
  assert.equal(new Set(CATEGORIES.map((c) => c.value)).size, CATEGORIES.length)
  assert.equal(categoryLabel('software_it'), 'Software / IT')
  assert.equal(categoryLabel('unknown'), 'unknown')
  for (const v of ['pet_care', 'travel_courier', 'store_supermarket', 'academy_classes', 'astrology', 'building_materials']) {
    assert.ok(CATEGORIES.some((c) => c.value === v), v)
  }
  assert.equal(CATEGORIES[CATEGORIES.length - 1].value, 'other')
})

test('the category list matches the latest category check in the migrations', async () => {
  const fs = await import('node:fs')
  const path = await import('node:path')
  const dir = path.join(process.cwd(), '..', 'supabase', 'migrations')
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()
  let block = ''
  for (const f of files) {
    const sql = fs.readFileSync(path.join(dir, f), 'utf8')
    const m = /category (?:text check \()?in \(([^)]*)\)/s.exec(sql)
    if (m) block = m[1]
  }
  const inSql = [...block.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort()
  assert.deepEqual(inSql, CATEGORIES.map((c) => c.value).sort())
})
