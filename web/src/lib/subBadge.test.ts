import { test } from 'node:test'
import assert from 'node:assert/strict'
import { subBadge } from './subBadge.ts'

test('paid shows a tick and says paid', () => {
  assert.deepEqual(subBadge('paid'), { tone: 'paid', icon: 'check', label: 'Subscription paid' })
})

test('unpaid shows a cross and says not paid yet', () => {
  assert.deepEqual(subBadge('unpaid'), { tone: 'unpaid', icon: 'x', label: 'Subscription not paid yet' })
})

test('none is neutral with no icon', () => {
  assert.deepEqual(subBadge('none'), { tone: 'none', icon: null, label: 'No subscription due' })
})

test('an unknown value behaves as none, never green', () => {
  assert.equal(subBadge('weird' as never).tone, 'none')
})
