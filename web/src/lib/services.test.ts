import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateListing, callHref, whatsappHref, displayPhone, categoryLabel, CATEGORIES } from './services.ts'

const ok = { category: 'electrician', business_name: 'Sri Electric', description: 'Wiring and repairs', service_area: '', contact_phone: '98765 43210' }

test('validateListing accepts a good listing and mirrors the server rules', () => {
  assert.equal(validateListing(ok), null)
  assert.match(validateListing({ ...ok, category: '' }) ?? '', /Choose/)
  assert.match(validateListing({ ...ok, business_name: 'X' }) ?? '', /2 to 80/)
  assert.match(validateListing({ ...ok, description: 'abc' }) ?? '', /few words/)
  assert.match(validateListing({ ...ok, description: 'x'.repeat(301) }) ?? '', /300/)
  assert.match(validateListing({ ...ok, service_area: 'x'.repeat(101) }) ?? '', /100/)
  assert.match(validateListing({ ...ok, contact_phone: '12345' }) ?? '', /valid contact/)
  assert.equal(validateListing({ ...ok, contact_phone: '+91 98765 43210' }), null)
})

test('phone helpers normalise to a country code', () => {
  assert.equal(callHref('98765 43210'), 'tel:+919876543210')
  assert.equal(whatsappHref('+91 98765 43210'), 'https://wa.me/919876543210')
  assert.equal(displayPhone('9876543210'), '+91 98765 43210')
})

test('every category has a unique value and a label', () => {
  assert.equal(new Set(CATEGORIES.map((c) => c.value)).size, CATEGORIES.length)
  assert.equal(categoryLabel('software_it'), 'Software / IT')
  assert.equal(categoryLabel('unknown'), 'unknown')
})

test('the category list matches the business_listings check in the migration', async () => {
  const fs = await import('node:fs')
  const path = await import('node:path')
  const dir = path.join(process.cwd(), '..', 'supabase', 'migrations')
  const file = fs.readdirSync(dir).find((f) => f.includes('business_listings'))
  assert.ok(file, 'migration not found')
  const sql = fs.readFileSync(path.join(dir, file as string), 'utf8')
  const block = /category in \(([^)]*)\)/s.exec(sql)?.[1] ?? ''
  const inSql = [...block.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort()
  assert.deepEqual(inSql, CATEGORIES.map((c) => c.value).sort())
})
