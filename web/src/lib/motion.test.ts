import { test } from 'node:test'
import assert from 'node:assert/strict'
import { easeOutCubic, countUpValue, prefersReducedMotion } from './motion.ts'

test('easeOutCubic endpoints and clamping', () => {
  assert.equal(easeOutCubic(0), 0)
  assert.equal(easeOutCubic(1), 1)
  assert.equal(easeOutCubic(-1), 0)
  assert.equal(easeOutCubic(2), 1)
})

test('easeOutCubic is monotonic', () => {
  let prev = -1
  for (let i = 0; i <= 20; i++) {
    const v = easeOutCubic(i / 20)
    assert.ok(v >= prev)
    prev = v
  }
})

test('countUpValue', () => {
  assert.equal(countUpValue(100, 0), 0)
  assert.equal(countUpValue(100, 1), 100)
  const mid = countUpValue(100, 0.5)
  assert.ok(mid > 50 && mid < 100)
  assert.ok(Number.isInteger(mid))
  assert.equal(countUpValue(0, 0.5), 0)
  assert.equal(countUpValue(Number.NaN, 1), 0)
})

test('prefersReducedMotion is false without a window', () => {
  assert.equal(prefersReducedMotion(), false)
})
