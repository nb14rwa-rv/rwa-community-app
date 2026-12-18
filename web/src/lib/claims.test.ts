import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  validateClaim, pendingTotal, claimableAmount, latestRejected, claimAgeDays, isOverdueClaim,
  claimWhatsappUrl, committeeWhatsappDisplay, CONFIRM_WITHIN_DAYS, type ClaimRow,
} from './claims.ts'

const ok = { amount: '500', reference: 'UTR123456', paidOn: '2026-12-18' }
const row = (o: Partial<ClaimRow>): ClaimRow => ({
  id: 'c', person_id: 'p1', amount: 100, upi_ref: 'UTR000001', paid_on: '2026-12-10',
  status: 'pending', reject_reason: null, created_at: '2026-12-10T00:00:00Z', ...o,
})

test('validateClaim accepts a good claim', () => {
  assert.equal(validateClaim(ok, 1000, '2026-12-18'), null)
})
test('validateClaim flags a short reference, punctuation not counting', () => {
  assert.match(validateClaim({ ...ok, reference: 'abc' }, 1000, '2026-12-18') ?? '', /transaction reference/)
  assert.match(validateClaim({ ...ok, reference: '12-34' }, 1000, '2026-12-18') ?? '', /transaction reference/)
  assert.match(validateClaim({ ...ok, reference: '   ' }, 1000, '2026-12-18') ?? '', /transaction reference/)
})
test('validateClaim flags bad amounts', () => {
  assert.match(validateClaim({ ...ok, amount: '0' }, 1000, '2026-12-18') ?? '', /whole rupees/)
  assert.match(validateClaim({ ...ok, amount: '1.5' }, 1000, '2026-12-18') ?? '', /whole rupees/)
  assert.match(validateClaim({ ...ok, amount: '1200' }, 1000, '2026-12-18') ?? '', /unclaimed dues \(Rs 1000\)/)
})
test('validateClaim flags a missing or future date', () => {
  assert.match(validateClaim({ ...ok, paidOn: '' }, 1000, '2026-12-18') ?? '', /date/)
  assert.match(validateClaim({ ...ok, paidOn: '2026-12-19' }, 1000, '2026-12-18') ?? '', /future/)
})
test('pendingTotal sums only that person pending claims', () => {
  const claims = [row({ amount: 400 }), row({ amount: 100, status: 'rejected' }), row({ amount: 50, person_id: 'p2' })]
  assert.equal(pendingTotal(claims, 'p1'), 400)
})
test('claimableAmount subtracts pending and never goes negative', () => {
  assert.equal(claimableAmount(1000, [row({ amount: 400 })], 'p1'), 600)
  assert.equal(claimableAmount(1000, [row({ amount: 1500 })], 'p1'), 0)
})
test('latestRejected returns the newest rejected claim only when nothing is pending', () => {
  const old = row({ id: 'a', status: 'rejected', created_at: '2026-12-01T00:00:00Z', reject_reason: 'old' })
  const newer = row({ id: 'b', status: 'rejected', created_at: '2026-12-05T00:00:00Z', reject_reason: 'new' })
  assert.equal(latestRejected([old, newer], 'p1')?.id, 'b')
  assert.equal(latestRejected([old, newer, row({ id: 'c' })], 'p1'), null)
  assert.equal(latestRejected([], 'p1'), null)
})
test('a claim is overdue after 7 days, not on day 7', () => {
  assert.equal(CONFIRM_WITHIN_DAYS, 7)
  const created = '2026-12-01T00:00:00Z'
  assert.equal(claimAgeDays(created, new Date('2026-12-08T10:00:00Z')), 7)
  assert.equal(isOverdueClaim(created, new Date('2026-12-08T10:00:00Z')), false)
  assert.equal(isOverdueClaim(created, new Date('2026-12-09T00:00:01Z')), true)
})
test('claimWhatsappUrl opens the committee chat with door, amount and reference', () => {
  const url = claimWhatsappUrl({ personName: 'Asha K', houseNo: '91A', amount: 1000, reference: 'UTR123456' })
  assert.ok(url.startsWith('https://wa.me/919731344233?text='))
  const text = decodeURIComponent(url.split('?text=')[1])
  assert.match(text, /91A/)
  assert.match(text, /1000/)
  assert.match(text, /UTR123456/)
  assert.match(text, /Asha K/)
})
test('committeeWhatsappDisplay shows the committee number readably', () => {
  assert.equal(committeeWhatsappDisplay(), '+91 97313 44233')
})
