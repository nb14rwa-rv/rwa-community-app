import { test } from 'node:test'
import assert from 'node:assert/strict'
import { plannedAmount, budgetTotal, spendBand, pctOf, giftBand, categoryCompare } from './budget.ts'
import type { BudgetLine, Variable } from './budget.ts'

const vars: Variable[] = [{ id: 'v1', name: 'Attendees', value: 150 }]
const line = (o: Partial<BudgetLine>): BudgetLine => ({ id: 'l', category: 'food', label: 'x', qty: 1, qty_variable_id: null, unit_cost: 0, ...o })

test('plannedAmount: flat, variable-linked, dangling link, rounding', () => {
  assert.equal(plannedAmount(line({ qty: 1, unit_cost: 5000 }), vars), 5000)
  assert.equal(plannedAmount(line({ qty_variable_id: 'v1', unit_cost: 120 }), vars), 18000)
  assert.equal(plannedAmount(line({ qty_variable_id: 'gone', unit_cost: 120 }), vars), 0)
  assert.equal(plannedAmount(line({ qty: 2.5, unit_cost: 101 }), vars), 253)
})

test('budgetTotal sums lines', () => {
  assert.equal(budgetTotal([line({ unit_cost: 100 }), line({ qty_variable_id: 'v1', unit_cost: 2 })], vars), 400)
  assert.equal(budgetTotal([], vars), 0)
})

test('spendBand thresholds', () => {
  assert.equal(spendBand(10, 0), 'none')
  assert.equal(spendBand(89, 100), 'ok')
  assert.equal(spendBand(90, 100), 'near')
  assert.equal(spendBand(100, 100), 'near')
  assert.equal(spendBand(101, 100), 'over')
  assert.equal(spendBand(0, 100), 'ok')
})

test('pctOf guards zero and does not clamp above 100', () => {
  assert.equal(pctOf(5, 0), 0)
  assert.equal(pctOf(1, 2), 50)
  assert.equal(pctOf(150, 100), 150)
  assert.equal(pctOf(-5, 100), 0)
})

test('giftBand labels', () => {
  assert.equal(giftBand(499), 'Under 500')
  assert.equal(giftBand(500), '500 to 999')
  assert.equal(giftBand(999), '500 to 999')
  assert.equal(giftBand(1000), '1,000 to 4,999')
  assert.equal(giftBand(5000), '5,000 and over')
})

test('categoryCompare unions categories, largest first', () => {
  const r = categoryCompare(
    [line({ category: 'food', unit_cost: 1000 }), line({ category: 'decor', unit_cost: 200 })],
    vars,
    [{ category: 'food', total: 800 }, { category: 'stage', total: 5000 }],
  )
  assert.deepEqual(r, [
    { category: 'stage', planned: 0, actual: 5000 },
    { category: 'food', planned: 1000, actual: 800 },
    { category: 'decor', planned: 200, actual: 0 },
  ])
})
