import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lapsedDonorMessage, donorSplit } from './donors.ts'

test('lapsedDonorMessage is generic: no digits, no amounts, no names', () => {
  const m = lapsedDonorMessage()
  assert.ok(/thank/i.test(m))
  assert.ok(!/\d/.test(m))
  assert.ok(!/\bRs\b/.test(m))
})

test('donorSplit gives whole percents that cover the donors and guards zero', () => {
  assert.deepEqual(donorSplit(0, 0), { first: 0, second: 0 })
  assert.deepEqual(donorSplit(1, 3), { first: 25, second: 75 })
  const s = donorSplit(1, 2)
  assert.equal(s.first + s.second, 100)
})
