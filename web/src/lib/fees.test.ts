import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  fyLabel,
  paymentNote,
  upiUri,
  dueAmount,
  outstandingTotal,
  groupByPerson,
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
