import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  fyLabel,
  paymentNote,
  upiUri,
  dueAmount,
  outstandingTotal,
  groupByPerson,
  payersWithDues,
  paidDetail,
  formatDate,
  type FeeRow,
} from './fees.ts'

function row(o: Partial<FeeRow>): FeeRow {
  return {
    person_id: 'p1',
    full_name: 'A',
    fee_type: 'subscription',
    year: 2026,
    amount: 500,
    paid_amount: 0,
    paid: false,
    payer_kind: 'O',
    house_no: '91A',
    receipt_no: null,
    paid_on: null,
    ...o,
  }
}

test('fyLabel formats the financial year', () => {
  assert.equal(fyLabel(2021), '2021-22')
  assert.equal(fyLabel(2026), '2026-27')
  assert.equal(fyLabel(2099), '2099-00')
})

test('paymentNote is safe for UPI notes', () => {
  assert.equal(paymentNote('91A', 'O', 2026), 'RWA-91A-O-2026')
  assert.equal(paymentNote('5/1', 'T', 2025), 'RWA-5-1-T-2025')
  assert.equal(paymentNote(' 13-5C ', 'O', 2026), 'RWA-13-5C-O-2026')
  for (const d of ['5/1', 'a b', ' 7 / 8 ']) {
    const n = paymentNote(d, 'O', 2026)
    assert.ok(!n.includes('/') && !n.includes(' '))
  }
})

test('upiUri builds the link', () => {
  assert.equal(
    upiUri({ vpa: 'rwa@bank', payee: 'Test Assoc', amount: 1000, note: 'RWA-91A-O-2026' }),
    'upi://pay?pa=rwa@bank&pn=Test%20Assoc&am=1000.00&cu=INR&tn=RWA-91A-O-2026',
  )
})

test('dueAmount is never negative; outstandingTotal sums unpaid dues', () => {
  assert.equal(dueAmount(row({ amount: 500, paid_amount: 600 })), 0)
  const rows = [
    row({ paid: true, paid_amount: 500 }),
    row({ paid: false }),
    row({ paid: false, paid_amount: 200 }),
  ]
  assert.equal(outstandingTotal(rows), 800)
})

test('groupByPerson sorts people by name, years descending, null kind is O', () => {
  const g = groupByPerson([
    row({ person_id: 'b', full_name: 'Zed', year: 2021, payer_kind: null }),
    row({ person_id: 'a', full_name: 'Amy', year: 2021, payer_kind: 'T' }),
    row({ person_id: 'a', full_name: 'Amy', year: 2026, payer_kind: 'T' }),
  ])
  assert.deepEqual(g.map((x) => x.full_name), ['Amy', 'Zed'])
  assert.deepEqual(g[0].years.map((y) => y.year), [2026, 2021])
  assert.equal(g[0].payer_kind, 'T')
  assert.equal(g[1].payer_kind, 'O')
})

test('formatDate renders d Mon yyyy and passes through non-dates', () => {
  assert.equal(formatDate('2023-02-10'), '10 Feb 2023')
  assert.equal(formatDate('nope'), 'nope')
})

test('paidDetail combines receipt and date', () => {
  assert.equal(paidDetail(row({ receipt_no: '363', paid_on: '2023-02-10' })), 'Receipt 363 \u00b7 10 Feb 2023')
  assert.equal(paidDetail(row({ receipt_no: '12, 15', paid_on: '2023-02-10' })), 'Receipts 12, 15 \u00b7 10 Feb 2023')
  assert.equal(paidDetail(row({ receipt_no: '363' })), 'Receipt 363')
  assert.equal(paidDetail(row({ receipt_no: '12, 15' })), 'Receipts 12, 15')
  assert.equal(paidDetail(row({ paid_on: '2023-02-10' })), 'Paid on 10 Feb 2023')
  assert.equal(paidDetail(row({})), null)
})

test('reminderUrl: phone uses wa.me, desktop uses WhatsApp Web, numbers normalised', async () => {
  const { reminderUrl, reminderMessage, isMobileDevice, personOutstanding } = await import('./fees.ts')
  assert.equal(reminderUrl('98765 43210', 'Hi a&b', true), 'https://wa.me/919876543210?text=Hi%20a%26b')
  assert.equal(reminderUrl('+91 98765 43210', 'Hi', false), 'https://web.whatsapp.com/send?phone=919876543210&text=Hi')
  assert.equal(reminderUrl(null, 'Hi', false), 'https://web.whatsapp.com/send?text=Hi')
  assert.equal(reminderUrl('12345', 'Hi', true), 'https://wa.me/?text=Hi')
  assert.match(reminderMessage({ firstName: 'Asha', houseNo: '91A', due: 1500, appUrl: 'https://x.y' }), /Rs 1500 for door 91A/)
  const msg = reminderMessage({ firstName: 'Asha', houseNo: '91A', due: 1500, appUrl: 'https://x.y' })
  assert.match(msg, /https:\/\/x\.y\/\?no=91A(\s|$)/) // opens straight on that door's dues
  assert.match(msg, /I've paid/)
  assert.match(reminderMessage({ firstName: 'A', houseNo: '12 B/1', due: 1, appUrl: 'https://x.y' }), /\?no=12%20B%2F1/)
  assert.equal(isMobileDevice('Mozilla/5.0 (Linux; Android 14)'), true)
  assert.equal(isMobileDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), false)
  assert.equal(isMobileDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), true) // iPad
  assert.equal(isMobileDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0), false) // real Mac
  assert.equal(personOutstanding([]), 0)
})

test('combinedPaymentNote lists years and marks life membership', async () => {
  const { combinedPaymentNote } = await import('./fees.ts')
  assert.equal(combinedPaymentNote('91A', 'O', [{ year: 2026, fee_type: 'subscription' }]), 'RWA-91A-O-2026')
  assert.equal(combinedPaymentNote('91A', 'O', [{ year: 2026, fee_type: 'subscription' }, { year: 2025, fee_type: 'subscription' }]), 'RWA-91A-O-2025-2026')
  assert.equal(combinedPaymentNote(' 5/1 ', 'T', [{ year: 2026, fee_type: 'membership' }, { year: 2026, fee_type: 'subscription' }]), 'RWA-5-1-T-LM-2026')
})

test('validatePayment mirrors the server rules', async () => {
  const { validatePayment } = await import('./fees.ts')
  const base = { amount: '500', mode: 'upi' as const, paidOn: '2026-12-01', reference: 'UTR1', receiptNo: '', receivedBy: '' }
  assert.equal(validatePayment(base, 1000, '2026-12-12'), null)
  assert.match(validatePayment({ ...base, amount: '0' }, 1000, '2026-12-12') ?? '', /whole rupees/)
  assert.match(validatePayment({ ...base, amount: '12.5' }, 1000, '2026-12-12') ?? '', /whole rupees/)
  assert.match(validatePayment({ ...base, amount: '1500' }, 1000, '2026-12-12') ?? '', /more than the dues/)
  assert.match(validatePayment({ ...base, paidOn: '2026-12-20' }, 1000, '2026-12-12') ?? '', /future/)
  assert.match(validatePayment({ ...base, reference: ' ' }, 1000, '2026-12-12') ?? '', /bank reference/)
  assert.match(validatePayment({ ...base, mode: 'cash' }, 1000, '2026-12-12') ?? '', /receipt number/)
  assert.match(validatePayment({ ...base, mode: 'cash', receiptNo: 'R1' }, 1000, '2026-12-12') ?? '', /received the cash/)
  assert.equal(validatePayment({ ...base, mode: 'cash', receiptNo: 'R1', receivedBy: 'Sec' }, 1000, '2026-12-12'), null)
})

test('groupPaymentBatches sums rows of one payment and flags reversed ones', async () => {
  const { groupPaymentBatches } = await import('./fees.ts')
  const rows = [
    { id: 'a', batch_id: 'b1', amount: 300, method: 'upi', reference: 'U1', receipt_no: null, received_by_name: null, paid_on: '2026-12-01', reverses_payment_id: null },
    { id: 'b', batch_id: 'b1', amount: 200, method: 'upi', reference: 'U1', receipt_no: null, received_by_name: null, paid_on: '2026-12-01', reverses_payment_id: null },
    { id: 'c', batch_id: 'b2', amount: 500, method: 'cash', reference: null, receipt_no: 'R9', received_by_name: 'Sec', paid_on: '2026-12-05', reverses_payment_id: null },
    { id: 'd', batch_id: 'b3', amount: -500, method: 'cash', reference: null, receipt_no: 'R9', received_by_name: 'Sec', paid_on: '2026-12-06', reverses_payment_id: 'c' },
  ]
  const out = groupPaymentBatches(rows)
  assert.equal(out.length, 2)
  assert.equal(out[0].batch_id, 'b2'); assert.equal(out[0].reversed, true); assert.equal(out[0].detail, 'Receipt R9, received by Sec')
  assert.equal(out[1].amount, 500); assert.equal(out[1].reversed, false); assert.equal(out[1].detail, 'Ref U1')
})

test('payersWithDues lists only people who still owe, with what they owe, by name', () => {
  const row = (person_id: string, full_name: string, year: number, amount: number, paid_amount: number, kind: 'O' | 'T'): FeeRow => ({
    person_id, full_name, fee_type: 'subscription', year, amount, paid_amount, paid: paid_amount >= amount,
    payer_kind: kind, house_no: '91A', receipt_no: null, paid_on: null,
  })
  const out = payersWithDues([
    row('t', 'Asha', 2026, 1000, 0, 'T'),
    row('o', 'Ravi', 2025, 1000, 400, 'O'),
    row('o', 'Ravi', 2026, 1000, 0, 'O'),
    row('x', 'Paid Up', 2026, 1000, 1000, 'O'),
  ])
  assert.deepEqual(out.map((p) => [p.person_id, p.due, p.payer_kind]), [['t', 1000, 'T'], ['o', 1600, 'O']])
  assert.deepEqual(payersWithDues([]), [])
})

test('a saved QR may be refused above Rs 2000', async () => {
  const { savedQrMayBeRefused } = await import('./fees.ts')
  assert.equal(savedQrMayBeRefused(2000), false)
  assert.equal(savedQrMayBeRefused(2001), true)
})

test('a QR data URL becomes a PNG file that can be shared', async () => {
  const { dataUrlToFile } = await import('./fees.ts')
  const file = dataUrlToFile('data:image/png;base64,iVBORw0KGgo=', 'qr.png')
  assert.equal(file.name, 'qr.png')
  assert.equal(file.type, 'image/png')
  assert.deepEqual([...new Uint8Array(await file.arrayBuffer())], [137, 80, 78, 71, 13, 10, 26, 10])
})
