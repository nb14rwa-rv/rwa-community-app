import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarize, type DemoRow } from './demographics.ts'

test('no rows gives all zeros', () => {
  const s = summarize([])
  assert.equal(s.total, 0)
  assert.deepEqual(s.byGender, { F: 0, M: 0, O: 0, unknown: 0 })
  assert.deepEqual(s.byBand['18-39'], { F: 0, M: 0, O: 0, unknown: 0, total: 0 })
})

test('rows add up by gender and by band, totals match the sum of n', () => {
  const rows: DemoRow[] = [
    { gender: 'F', band: '18-39', n: 10 },
    { gender: 'M', band: '18-39', n: 8 },
    { gender: 'F', band: '60+', n: 4 },
    { gender: 'O', band: 'u18', n: 1 },
  ]
  const s = summarize(rows)
  assert.equal(s.total, 23)
  assert.deepEqual(s.byGender, { F: 14, M: 8, O: 1, unknown: 0 })
  assert.deepEqual(s.byBand['18-39'], { F: 10, M: 8, O: 0, unknown: 0, total: 18 })
  assert.equal(s.byBand['60+'].total, 4)
  assert.equal(s.byBand.u18.O, 1)
})

test('unknown gender and unknown band land in their own buckets', () => {
  const s = summarize([{ gender: 'unknown', band: 'unknown', n: 3 }, { gender: 'M', band: 'unknown', n: 2 }])
  assert.deepEqual(s.byBand.unknown, { F: 0, M: 2, O: 0, unknown: 3, total: 5 })
  assert.equal(s.byGender.unknown, 3)
  assert.equal(s.total, 5)
})

test('a label the database should never send is counted as unknown, not dropped', () => {
  const s = summarize([{ gender: 'X', band: '99', n: 2 }])
  assert.equal(s.total, 2)
  assert.equal(s.byBand.unknown.unknown, 2)
})
