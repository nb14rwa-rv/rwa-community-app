import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canReloadNow, reloadWhenSafe, watchForUpdates } from './updates.ts'

function target() {
  const l: Record<string, (() => void)[]> = {}
  return {
    l,
    addEventListener: (t: string, f: () => void) => { (l[t] ??= []).push(f) },
    removeEventListener: (t: string, f: () => void) => { l[t] = (l[t] ?? []).filter((x) => x !== f) },
    fire: (t: string) => (l[t] ?? []).slice().forEach((f) => f()),
  }
}

test('canReloadNow is false only while a form field has focus', () => {
  assert.equal(canReloadNow('INPUT'), false)
  assert.equal(canReloadNow('textarea'), false)
  assert.equal(canReloadNow('SELECT'), false)
  assert.equal(canReloadNow('BUTTON'), true)
  assert.equal(canReloadNow('BODY'), true)
  assert.equal(canReloadNow(null), true)
  assert.equal(canReloadNow(undefined), true)
})

test('watchForUpdates checks when the app is shown, when back online, and on the timer; stops when told', async () => {
  let checks = 0
  const reg = { update: async () => { checks++ } }
  const doc = Object.assign(target(), { visibilityState: 'hidden' })
  const win = target()
  let timerFn: () => void = () => {}
  const stop = watchForUpdates(reg, {
    doc, win, everyMs: 1000,
    setTimer: ((fn: () => void) => { timerFn = fn; return 7 as unknown as ReturnType<typeof setInterval> }) as unknown as typeof setInterval,
    clearTimer: (() => { timerFn = () => {} }) as unknown as typeof clearInterval,
  })
  doc.fire('visibilitychange')            // still hidden: no check
  assert.equal(checks, 0)
  doc.visibilityState = 'visible'
  doc.fire('visibilitychange')
  win.fire('online')
  timerFn()
  assert.equal(checks, 3)
  stop()
  doc.fire('visibilitychange'); win.fire('online'); timerFn()
  assert.equal(checks, 3)
})

test('watchForUpdates swallows an offline failure', async () => {
  const reg = { update: () => Promise.reject(new Error('offline')) }
  const doc = Object.assign(target(), { visibilityState: 'visible' })
  watchForUpdates(reg, { doc, win: target(), setTimer: (() => 1) as unknown as typeof setInterval })
  doc.fire('visibilitychange')
  await new Promise((r) => setTimeout(r, 5))   // no unhandled rejection
})

test('reloadWhenSafe reloads at once when nobody is typing', () => {
  let reloads = 0
  const doc = Object.assign(target(), { activeElement: { tagName: 'BODY' } })
  const win = Object.assign(target(), { location: { reload: () => { reloads++ } } })
  reloadWhenSafe({ doc, win })
  assert.equal(reloads, 1)
})

test('reloadWhenSafe waits while typing, then reloads once when the app is hidden', () => {
  let reloads = 0
  const doc = Object.assign(target(), { activeElement: { tagName: 'INPUT' }, visibilityState: 'visible' })
  const win = Object.assign(target(), { location: { reload: () => { reloads++ } } })
  reloadWhenSafe({ doc, win })
  assert.equal(reloads, 0)
  doc.visibilityState = 'hidden'
  doc.fire('visibilitychange')
  doc.fire('visibilitychange')
  assert.equal(reloads, 1)
})
