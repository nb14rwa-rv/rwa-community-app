import { test } from 'node:test'
import assert from 'node:assert/strict'
import { detectPlatform, installAdvice, type Env } from './pwa.ts'

const UA = {
  iosSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
  iosChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0.6312.52 Mobile/15E148 Safari/604.1',
  iosWhatsApp: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 WhatsApp/24.5.80',
  iosInstagram: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0.0',
  ipadSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
  androidChrome: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.6312.80 Mobile Safari/537.36',
  androidSamsung: 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/24.0 Chrome/117.0.0.0 Mobile Safari/537.36',
  androidFirefox: 'Mozilla/5.0 (Android 14; Mobile; rv:124.0) Gecko/124.0 Firefox/124.0',
  androidWebView: 'Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/123.0.0.0 Mobile Safari/537.36',
  winChrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36',
  winEdge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36 Edg/123.0.0.0',
  winFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:124.0) Gecko/20100101 Firefox/124.0',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
}
const env = (ua: string, over: Partial<Env> = {}): Env => ({ ua, standalone: false, canPrompt: false, installedBefore: false, ...over })

test('detectPlatform recognises device and browser', () => {
  assert.deepEqual(detectPlatform(UA.iosSafari), { os: 'ios', browser: 'safari', inApp: null })
  assert.deepEqual(detectPlatform(UA.iosChrome), { os: 'ios', browser: 'chrome', inApp: null })
  assert.deepEqual(detectPlatform(UA.androidChrome), { os: 'android', browser: 'chrome', inApp: null })
  assert.deepEqual(detectPlatform(UA.androidSamsung), { os: 'android', browser: 'samsung', inApp: null })
  assert.deepEqual(detectPlatform(UA.androidFirefox), { os: 'android', browser: 'firefox', inApp: null })
  assert.deepEqual(detectPlatform(UA.winChrome, 'Win32'), { os: 'windows', browser: 'chrome', inApp: null })
  assert.deepEqual(detectPlatform(UA.winEdge), { os: 'windows', browser: 'edge', inApp: null })
  assert.deepEqual(detectPlatform(UA.macSafari, 'MacIntel', 0), { os: 'mac', browser: 'safari', inApp: null })
})

test('an iPad posing as a Mac is treated as iOS', () => {
  assert.equal(detectPlatform(UA.ipadSafari, 'MacIntel', 5).os, 'ios')
  assert.equal(detectPlatform(UA.ipadSafari, 'MacIntel', 0).os, 'mac')
})

test('in-app browsers are detected', () => {
  assert.equal(detectPlatform(UA.iosWhatsApp).inApp, 'WhatsApp')
  assert.equal(detectPlatform(UA.iosInstagram).inApp, 'Instagram')
  assert.equal(detectPlatform(UA.androidWebView).inApp, 'an app')
  assert.equal(detectPlatform(UA.androidChrome).inApp, null)
})

test('already running installed: says so and gives no steps', () => {
  const a = installAdvice(env(UA.androidChrome, { standalone: true }))
  assert.equal(a.kind, 'installed')
  assert.deepEqual(a.steps, [])
})

test('inside an in-app browser: asks to open in a real browser first', () => {
  const ios = installAdvice(env(UA.iosWhatsApp))
  assert.equal(ios.kind, 'open-in-browser')
  assert.match(ios.steps.join(' '), /Safari/)
  const and = installAdvice(env(UA.androidWebView))
  assert.equal(and.kind, 'open-in-browser')
  assert.match(and.steps.join(' '), /Chrome/)
})

test('seen installed before (not iPhone): points to the existing icon, then how to re-add', () => {
  const a = installAdvice(env(UA.androidChrome, { installedBefore: true }))
  assert.equal(a.kind, 'already')
  assert.match(a.steps[0], /home screen/)
  assert.ok(a.steps.length > 1)
  // iPhone cannot tell, so it never claims "already installed".
  assert.equal(installAdvice(env(UA.iosSafari, { installedBefore: true })).kind, 'steps')
})

test('one-tap install is offered when the browser allows it', () => {
  assert.equal(installAdvice(env(UA.androidChrome, { canPrompt: true })).kind, 'prompt')
  assert.equal(installAdvice(env(UA.winChrome, { canPrompt: true })).kind, 'prompt')
})

test('iPhone Safari gets the Share > Add to Home Screen steps and the sign-in warning', () => {
  const a = installAdvice(env(UA.iosSafari))
  assert.equal(a.kind, 'steps')
  assert.match(a.steps.join(' '), /Share/)
  assert.match(a.steps.join(' '), /Add to Home Screen/)
  assert.match(a.note ?? '', /Google/)
})

test('iPhone Chrome is told where to look and to fall back to Safari', () => {
  const a = installAdvice(env(UA.iosChrome))
  assert.match(a.steps.join(' '), /Safari/)
})

test('Android browsers get their own menu wording', () => {
  assert.match(installAdvice(env(UA.androidChrome)).steps.join(' '), /Install app|Add to Home screen/)
  assert.match(installAdvice(env(UA.androidSamsung)).steps.join(' '), /Add page to/)
  assert.match(installAdvice(env(UA.androidFirefox)).steps.join(' '), /Install/)
})

test('desktop: Chrome and Edge install icon, Safari Add to Dock, Firefox unsupported', () => {
  assert.match(installAdvice(env(UA.winChrome)).steps.join(' '), /install icon/)
  assert.match(installAdvice(env(UA.winEdge)).steps.join(' '), /install icon/)
  assert.match(installAdvice(env(UA.macSafari, { platform: 'MacIntel' })).steps.join(' '), /Add to Dock/)
  assert.equal(installAdvice(env(UA.winFirefox)).kind, 'unsupported')
})
