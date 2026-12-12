import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runWidget } from './turnstile.ts'

type Opts = Record<string, (arg?: string) => void>

function fakeApi() {
  const removed: string[] = []
  let opts: Opts = {}
  let n = 0
  const api = {
    render: (_el: HTMLElement, o: Record<string, unknown>) => { opts = o as Opts; return `w${++n}` },
    remove: (id: string) => { removed.push(id) },
  }
  return { api, removed, fire: (name: string, arg?: string) => opts[name](arg) }
}

const el = {} as HTMLElement
const tick = () => new Promise((r) => setTimeout(r, 0))

test('success resolves the token and removes the widget once', async () => {
  const f = fakeApi()
  const w = runWidget(f.api, 'key', el)
  f.fire('callback', 'tok')
  assert.equal(await w.token, 'tok')
  await tick()
  w.cancel()
  assert.deepEqual(f.removed, ['w1'])
})

for (const [cb, msg] of [['error-callback', 'failed'], ['expired-callback', 'expired'], ['timeout-callback', 'timed out']]) {
  test(`${cb} rejects and removes the widget`, async () => {
    const f = fakeApi()
    const w = runWidget(f.api, 'key', el)
    f.fire(cb)
    await assert.rejects(w.token, new RegExp(msg))
    await tick()
    assert.deepEqual(f.removed, ['w1'])
  })
}

test('cancel (unmount) removes a pending widget and rejects the token', async () => {
  const f = fakeApi()
  const w = runWidget(f.api, 'key', el)
  w.cancel()
  await assert.rejects(w.token, /cancelled/)
  assert.deepEqual(f.removed, ['w1'])
  w.cancel()
  f.fire('error-callback')
  await tick()
  assert.deepEqual(f.removed, ['w1'], 'removed only once')
})
