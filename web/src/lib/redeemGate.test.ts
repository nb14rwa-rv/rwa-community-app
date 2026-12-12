import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRedeemGate } from './redeemGate.ts'

test('concurrent callers share one redeem and both wait for it', async () => {
  let calls = 0
  let release!: (v: boolean) => void
  const gate = createRedeemGate(() => 'tok', () => { calls++; return new Promise<boolean>((r) => { release = r }) })
  const a = gate()
  const b = gate()
  let bDone = false
  b.then(() => { bDone = true })
  await Promise.resolve()
  assert.equal(bDone, false)
  release(true)
  assert.equal(await a, true)
  assert.equal(await b, true)
  assert.equal(calls, 1)
})

test('nothing pending resolves null; a rejected redeem resolves false', async () => {
  assert.equal(await createRedeemGate(() => null, async () => true)(), null)
  assert.equal(await createRedeemGate(() => 'tok', async () => { throw new Error('x') })(), false)
})

test('token is taken once even across sequential calls', async () => {
  const toks = ['tok', null]
  let calls = 0
  const gate = createRedeemGate(() => toks.shift() ?? null, async () => { calls++; return true })
  assert.equal(await gate(), true)
  assert.equal(await gate(), null)
  assert.equal(calls, 1)
})
