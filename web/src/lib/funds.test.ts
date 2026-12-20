import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  validateExpense, validateReimbursement, validateDeposit, validateLink, validateFile, isDriveLink, sortSummaries, carriedNote,
  hasNoBill, noBillSummary, ledgerCsv, categoryLabel, type ExpenseForm, type FundSummary, type LedgerEntry,
} from './funds.ts'

const today = '2026-12-19'
const base: ExpenseForm = {
  amount: '400', spentOn: today, category: 'stage', description: 'stage frame hire for the day', payee: '', billNo: '',
  pettyCash: false, paidByKind: 'association', mode: 'cash', paidByName: 'Treasurer', reference: '',
}

test('a good association cash expense passes, with no bill and no payee', () => {
  assert.equal(validateExpense(base, today), null)
})

test('the amount must be whole rupees above zero', () => {
  for (const amount of ['0', '1.5', '', '-3', 'x']) assert.match(validateExpense({ ...base, amount }, today) ?? '', /whole rupees/)
})

test('the date must be given and not in the future', () => {
  assert.match(validateExpense({ ...base, spentOn: '' }, today) ?? '', /date/)
  assert.match(validateExpense({ ...base, spentOn: '2026-12-20' }, today) ?? '', /future/)
})

test('a description of at least 10 characters is required, even for petty cash', () => {
  assert.match(validateExpense({ ...base, description: 'tea', pettyCash: true }, today) ?? '', /at least 10/)
  assert.match(validateExpense({ ...base, description: '         x' }, today) ?? '', /at least 10/)
  assert.match(validateExpense({ ...base, description: 'x'.repeat(301) }, today) ?? '', /at most 300/)
})

test('an unknown category is refused', () => {
  assert.match(validateExpense({ ...base, category: 'party' }, today) ?? '', /category/)
})

test('the payer name is required; the wording follows who paid', () => {
  assert.match(validateExpense({ ...base, paidByName: ' ' }, today) ?? '', /Treasurer/)
  assert.match(validateExpense({ ...base, paidByKind: 'volunteer', paidByName: '' }, today) ?? '', /volunteer/)
})

test('an association UPI or bank spend needs a reference; a volunteer spend does not', () => {
  assert.match(validateExpense({ ...base, mode: 'upi' }, today) ?? '', /reference/)
  assert.equal(validateExpense({ ...base, mode: 'upi', reference: 'UTR9' }, today), null)
  assert.equal(validateExpense({ ...base, paidByKind: 'volunteer', mode: 'upi', paidByName: 'Ravi' }, today), null)
})

test('a reimbursement: date, not before the spend, payer name, reference unless cash', () => {
  const ok = { paidOn: today, mode: 'cash' as const, paidByName: 'Treasurer', reference: '' }
  assert.equal(validateReimbursement(ok, '2026-12-10', today), null)
  assert.match(validateReimbursement({ ...ok, paidOn: '2026-12-01' }, '2026-12-10', today) ?? '', /before the spend/)
  assert.match(validateReimbursement({ ...ok, paidOn: '2026-12-20' }, '2026-12-10', today) ?? '', /future/)
  assert.match(validateReimbursement({ ...ok, paidByName: '' }, '2026-12-10', today) ?? '', /who paid/)
  assert.match(validateReimbursement({ ...ok, mode: 'bank_transfer' }, '2026-12-10', today) ?? '', /reference/)
})

test('a cash deposit needs an amount, a date and a slip number', () => {
  const ok = { amount: '300', depositedOn: today, reference: 'SLIP-1' }
  assert.equal(validateDeposit(ok, today), null)
  assert.match(validateDeposit({ ...ok, amount: '0' }, today) ?? '', /whole rupees/)
  assert.match(validateDeposit({ ...ok, reference: ' ' }, today) ?? '', /slip/)
  assert.match(validateDeposit({ ...ok, depositedOn: '2027-01-01' }, today) ?? '', /future/)
})

test('only https Google Drive or Docs links are accepted', () => {
  assert.ok(isDriveLink('https://drive.google.com/file/d/1/view'))
  assert.ok(isDriveLink(' https://docs.google.com/document/d/2/edit '))
  for (const u of ['http://drive.google.com/x', 'https://evil.example/drive.google.com/', 'https://drive.google.com.evil.example/x', 'javascript:alert(1)', '']) {
    assert.equal(isDriveLink(u), false, u)
  }
  assert.match(validateLink({ title: '', docType: 'bill', url: 'https://drive.google.com/x' }) ?? '', /title/)
  assert.match(validateLink({ title: 'Q', docType: 'receipt', url: 'https://drive.google.com/x' }) ?? '', /type/)
  assert.equal(validateLink({ title: 'Q', docType: 'quotation', url: 'https://drive.google.com/x' }), null)
})

test('an uploaded file must be a small PDF or image with a title and type', () => {
  const ok = { title: 'Hall bill', docType: 'bill', file: { type: 'application/pdf', size: 1000 } }
  assert.equal(validateFile(ok), null)
  assert.match(validateFile({ ...ok, title: ' ' }) ?? '', /title/)
  assert.match(validateFile({ ...ok, docType: 'receipt' }) ?? '', /type/)
  assert.match(validateFile({ ...ok, file: null }) ?? '', /Choose a file/)
  assert.match(validateFile({ ...ok, file: { type: 'application/zip', size: 10 } }) ?? '', /PDF, JPG/)
  assert.match(validateFile({ ...ok, file: { type: 'image/png', size: 10 * 1024 * 1024 + 1 } }) ?? '', /10 MB/)
  assert.equal(validateFile({ ...ok, file: { type: 'image/jpeg', size: 10 * 1024 * 1024 } }), null)
})

const sum = (o: Partial<FundSummary>): FundSummary => ({ event_id: 'e', title: 't', starts_on: '2027-01-01', closed: false, collected: 0, spent: 0, balance: 0, carried: null, ...o })

test('summaries sort newest event first and general funds last', () => {
  const rows = [sum({ event_id: null, title: 'General funds', starts_on: null }), sum({ title: 'old', starts_on: '2026-01-01' }), sum({ title: 'new', starts_on: '2027-02-01' })]
  assert.deepEqual(sortSummaries(rows).map((r) => r.title), ['new', 'old', 'General funds'])
})

test('the closing note says surplus, shortfall or nothing', () => {
  assert.equal(carriedNote(null), null)
  assert.match(carriedNote(18000) ?? '', /Rs 18,000 carried to general funds/)
  assert.match(carriedNote(-2500) ?? '', /shortfall of Rs 2,500/)
  assert.match(carriedNote(0) ?? '', /nothing left/)
})

const entry = (o: Partial<LedgerEntry>): LedgerEntry => ({
  kind: 'expense', entry_id: 'x', entry_date: today, who: 'w', detail: 'd', category: 'food', amount: 100, method: 'cash',
  reference: null, paid_by_kind: 'association', reimbursement: null, bill_no: null, petty_cash: false, reversed: false, doc_count: 0, expense_id: null, reimbursement_id: null, ...o,
})

test('"no bill" means no bill number, no document and not reversed', () => {
  assert.equal(hasNoBill(entry({})), true)
  assert.equal(hasNoBill(entry({ bill_no: 'B1' })), false)
  assert.equal(hasNoBill(entry({ doc_count: 1 })), false)
  assert.equal(hasNoBill(entry({ reversed: true })), false)
  assert.equal(hasNoBill(entry({ kind: 'donation' })), false)
  assert.deepEqual(noBillSummary([entry({ amount: 50 }), entry({ amount: 70 }), entry({ bill_no: 'B' })]), { count: 2, total: 120 })
})

test('the CSV quotes commas and quotes and neutralises formula-looking text', () => {
  const csv = ledgerCsv([entry({ who: '=HYPERLINK("x")', detail: 'tea, biscuits', category: 'food' })])
  const [head, line] = csv.split('\r\n')
  assert.match(head, /^Date,Type,Who/)
  assert.match(line, /"'=HYPERLINK\(""x""\)"/)
  assert.match(line, /"tea, biscuits"/)
  assert.match(line, /,Food,/)
  assert.equal(categoryLabel('sound_light'), 'Sound and light')
})
