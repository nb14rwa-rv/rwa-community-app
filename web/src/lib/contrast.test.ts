import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseColor, composite, contrastRatio } from './contrast.ts'

test('black on white is 21:1', () => {
  assert.equal(Math.round(contrastRatio('#000000', '#ffffff') * 100) / 100, 21)
})

test('#767676 on white is about 4.54', () => {
  const r = contrastRatio('#767676', '#ffffff')
  assert.ok(Math.abs(r - 4.54) < 0.02, `got ${r}`)
})

test('white at 50% over black is mid grey within 1', () => {
  const c = composite(parseColor('rgba(255,255,255,.5)'), parseColor('#000000'))
  for (const ch of [c.r, c.g, c.b]) assert.ok(Math.abs(ch - 128) <= 1, `got ${ch}`)
  assert.equal(c.a, 1)
})

test('parseColor reads hex and rgb forms', () => {
  assert.deepEqual(parseColor('#fff'), { r: 255, g: 255, b: 255, a: 1 })
  assert.deepEqual(parseColor('#ffffff'), { r: 255, g: 255, b: 255, a: 1 })
  const h8 = parseColor('#ffffff80')
  assert.equal(h8.r, 255)
  assert.ok(Math.abs(h8.a - 0.502) < 0.01)
  assert.deepEqual(parseColor('rgba(0,0,0,.5)'), { r: 0, g: 0, b: 0, a: 0.5 })
  assert.deepEqual(parseColor('rgb(10, 20, 30)'), { r: 10, g: 20, b: 30, a: 1 })
})

test('translucent background is composited over the backdrop', () => {
  const onWhite = contrastRatio('#000000', 'rgba(255,255,255,.5)', '#ffffff')
  const onBlack = contrastRatio('#ffffff', 'rgba(255,255,255,.5)', '#000000')
  assert.ok(onWhite > 20.9)
  const blackOnGrey = contrastRatio('#000000', 'rgba(255,255,255,.5)', '#000000')
  assert.ok(blackOnGrey > 5 && blackOnGrey < 6, `got ${blackOnGrey}`)
  assert.ok(onBlack > 3 && onBlack < 6)
})
