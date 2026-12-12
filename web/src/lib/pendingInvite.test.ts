import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { stashInvite, takePendingInvite } from './pendingInvite.ts'

const T = 'abc_DEF-123xyzABC_-098'

function stub() {
  const m = new Map<string, string>()
  ;(globalThis as any).sessionStorage = {
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
    removeItem: (k: string) => { m.delete(k) },
  }
  return m
}

let store: Map<string, string>
beforeEach(() => { store = stub() })

test('stash then take returns the token once, then null', () => {
  stashInvite(T)
  assert.equal(takePendingInvite(), T)
  assert.equal(takePendingInvite(), null)
  assert.equal(store.size, 0)
})

test('take with nothing stashed is null', () => {
  assert.equal(takePendingInvite(), null)
})

test('a garbage stashed value is rejected and removed', () => {
  store.set('nb14.pendingInvite', '<script>alert(1)</script>')
  assert.equal(takePendingInvite(), null)
  assert.equal(store.size, 0)
})
