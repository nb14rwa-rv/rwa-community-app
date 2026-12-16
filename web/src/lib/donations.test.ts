import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateDonation, donationLedger, type DonationForm, type DonationRow } from './donations.ts'

const today = '2026-12-17'
const upi: DonationForm = { donorName: '', amount: '500', mode: 'upi', paidOn: today, reference: 'UTR123', receiptNo: '', receivedBy: '', purpose: '' }
const cash: DonationForm = { ...upi, mode: 'cash', reference: '', receiptNo: 'R-9', receivedBy: 'Treasurer' }

test('a good UPI donation and a good cash donation pass', () => {
  assert.equal(validateDonation(upi, true, today), null)
  assert.equal(validateDonation(cash, true, today), null)
})

test('the amount must be whole rupees above zero', () => {
  for (const amount of ['0', '12.5', '', '-5', 'abc']) {
    assert.match(validateDonation({ ...upi, amount }, true, today) ?? '', /whole rupees/)
  }
})

test('a large amount is fine (no dues cap on donations)', () => {
  assert.equal(validateDonation({ ...upi, amount: '250000' }, true, today), null)
})

test('the date must be given and not in the future', () => {
  assert.match(validateDonation({ ...upi, paidOn: '' }, true, today) ?? '', /date/)
  assert.match(validateDonation({ ...upi, paidOn: '2026-12-18' }, true, today) ?? '', /future/)
})

test('UPI or bank needs a reference; cash needs a receipt number and who received it', () => {
  assert.match(validateDonation({ ...upi, reference: '  ' }, true, today) ?? '', /reference/)
  assert.match(validateDonation({ ...cash, receiptNo: '' }, true, today) ?? '', /receipt/)
  assert.match(validateDonation({ ...cash, receivedBy: ' ' }, true, today) ?? '', /received/)
})

test('an outsider needs a donor name; a resident does not', () => {
  assert.match(validateDonation({ ...upi, donorName: '   ' }, false, today) ?? '', /name/)
  assert.equal(validateDonation({ ...upi, donorName: 'Mr Outside' }, false, today), null)
  assert.equal(validateDonation({ ...upi, donorName: '   ' }, true, today), null)
})

test('the purpose is at most 120 characters', () => {
  assert.equal(validateDonation({ ...upi, purpose: 'x'.repeat(120) }, true, today), null)
  assert.match(validateDonation({ ...upi, purpose: 'x'.repeat(121) }, true, today) ?? '', /120/)
})

const row = (o: Partial<DonationRow>): DonationRow => ({
  id: 'id', batch_id: 'b', donor_name: 'A', house_no: null, amount: 100, method: 'upi', paid_on: '2026-12-01',
  purpose: null, reverses_donation_id: null, created_at: '2026-12-01T00:00:00Z', ...o,
})

test('a donation and its reversal row become one reversed entry', () => {
  const out = donationLedger([
    row({ id: 'r1', batch_id: 'b2', amount: -100, reverses_donation_id: 'd1' }),
    row({ id: 'd1', batch_id: 'b1' }),
  ])
  assert.equal(out.length, 1)
  assert.equal(out[0].batch_id, 'b1')
  assert.equal(out[0].reversed, true)
})

test('an unreversed donation stays unreversed and input order is kept', () => {
  const out = donationLedger([row({ id: 'd2', batch_id: 'b2', donor_name: 'B' }), row({ id: 'd1', batch_id: 'b1' })])
  assert.deepEqual(out.map((d) => [d.batch_id, d.reversed]), [['b2', false], ['b1', false]])
})
