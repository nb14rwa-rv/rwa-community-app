import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseInviteToken, inviteUrl, inviteMessage, expiryLabel, supportWhatsAppUrl, SUPPORT_MESSAGE, whatsAppShareUrl, inviteRequestMessage, validateInviteRequest } from './invite.ts'

const T = 'abc_DEF-123xyzABC_-098'

test('token is 22 chars in the fixture', () => assert.equal(T.length, 22))

test('parseInviteToken accepts bare, hash and full URL forms', () => {
  assert.equal(parseInviteToken(T), T)
  assert.equal(parseInviteToken('#' + T), T)
  assert.equal(parseInviteToken('  ' + T + '  '), T)
  assert.equal(parseInviteToken(`https://nb14-rwa.pages.dev/join#${T}.`), T)
  assert.equal(parseInviteToken(`(https://nb14-rwa.pages.dev/join#${T}),`), T)
  assert.equal(parseInviteToken(`https://nb14-rwa.pages.dev/join#${T}&x=1`), T)
  assert.equal(parseInviteToken(`https://nb14-rwa.pages.dev/join#${T}\n`), T)
})

test('parseInviteToken rejects bad input and never throws', () => {
  for (const bad of ['', '#', 'abc def', 'x'.repeat(400), '#' + 'x'.repeat(400), '<script>', 'abcde', '#abcde', '\u0928\u092e\u0938\u094d\u0924\u0947']) {
    assert.equal(parseInviteToken(bad), null, JSON.stringify(bad.slice(0, 20)))
  }
  assert.equal(parseInviteToken(undefined as unknown as string), null)
  assert.equal(parseInviteToken(null as unknown as string), null)
  assert.equal(parseInviteToken(12345 as unknown as string), null)
  assert.equal(parseInviteToken({} as unknown as string), null)
})

test('parseInviteToken length bounds are 20 to 24', () => {
  assert.equal(parseInviteToken('a'.repeat(19)), null)
  assert.equal(parseInviteToken('a'.repeat(20)), 'a'.repeat(20))
  assert.equal(parseInviteToken('a'.repeat(24)), 'a'.repeat(24))
  assert.equal(parseInviteToken('a'.repeat(25)), null)
})

test('inviteUrl puts the token in the fragment', () => {
  assert.equal(inviteUrl('https://nb14-rwa.pages.dev', 'T'), 'https://nb14-rwa.pages.dev/join#T')
})

test('inviteMessage mentions name, url and single use; qr throws', () => {
  const m = inviteMessage({ firstName: 'Asha', url: 'https://x.test/join#T', channel: 'link' })
  assert.ok(m.includes('Asha'))
  assert.ok(m.includes('https://x.test/join#T'))
  assert.ok(m.includes('single use'))
  assert.throws(() => inviteMessage({ firstName: 'Asha', url: 'u', channel: 'qr' }))
})

test('whatsAppShareUrl (wa.me, phone app or desktop) pre-fills the encoded text without a phone', () => {
  assert.equal(whatsAppShareUrl('Hi a&b #x'), 'https://wa.me/?text=Hi%20a%26b%20%23x')
})

test('supportWhatsAppUrl builds a wa.me link', () => {
  assert.equal(supportWhatsAppUrl('+91 98765 43210', 'Hi'), 'https://wa.me/919876543210?text=Hi')
  assert.equal(supportWhatsAppUrl('+91 98765 43210', 'Hi there'), 'https://wa.me/919876543210?text=Hi%20there')
  assert.equal(supportWhatsAppUrl('98765 43210', 'Hi'), 'https://wa.me/919876543210?text=Hi')
  assert.equal(supportWhatsAppUrl('4155550100', 'Hi'), 'https://wa.me/914155550100?text=Hi')
  assert.equal(supportWhatsAppUrl('+1 415 555 0100', 'Hi'), 'https://wa.me/14155550100?text=Hi')
  assert.equal(supportWhatsAppUrl(undefined, 'Hi'), null)
  assert.equal(supportWhatsAppUrl('', 'Hi'), null)
  assert.equal(supportWhatsAppUrl('abc', 'Hi'), null)
})

test('expiryLabel', () => {
  const now = new Date('2026-12-12T00:00:00Z')
  assert.equal(expiryLabel('2026-12-19T00:00:00Z', now), 'expires in 7 days')
  assert.equal(expiryLabel('2026-12-12T00:15:00Z', now), 'expires in 15 minutes')
  assert.equal(expiryLabel('2026-12-12T03:00:00Z', now), 'expires in 3 hours')
  assert.equal(expiryLabel('2026-12-13T00:00:00Z', now), 'expires in 1 day')
  assert.equal(expiryLabel('2026-12-11T00:00:00Z', now), 'expired')
  assert.equal(expiryLabel('2026-12-12T00:00:00Z', now), 'expired')
})

test('SUPPORT_MESSAGE yields a well-formed support link', () => {
  const url = supportWhatsAppUrl('+91 90000 00000', SUPPORT_MESSAGE)
  assert.ok(url && url.startsWith('https://wa.me/919000000000?text=Hi%2C%20I%20need'))
  assert.equal(new URL(url).searchParams.get('text'), SUPPORT_MESSAGE)
})

test('inviteRequestMessage includes door and the optional name and mobile', () => {
  assert.equal(inviteRequestMessage({ door: ' 91A ' }), 'Hi, I need my invite link for the NB 14th Block RWA app.\nDoor number: 91A')
  assert.equal(
    inviteRequestMessage({ name: 'Asha  Rao', door: '91A', mobile: '98765 43210' }),
    'Hi, I need my invite link for the NB 14th Block RWA app.\nName: Asha Rao\nDoor number: 91A\nMobile: 98765 43210',
  )
})

test('inviteRequestMessage ends with the admin link when an origin is given', () => {
  const m = inviteRequestMessage({ name: 'Asha Rao', door: '91A', mobile: '98765 43210', origin: 'https://x.test' })
  const last = m.split('\n').pop()!
  assert.ok(last.startsWith('Admin: https://x.test/admin?invite=91A'))
  assert.ok(last.includes('name=Asha%20Rao') || last.includes('name=Asha+Rao'))
  assert.ok(!inviteRequestMessage({ door: '91A' }).includes('Admin:'))
})

test('validateInviteRequest needs a door and a sane mobile if given', () => {
  assert.equal(validateInviteRequest({ door: '91A', mobile: '' }), null)
  assert.equal(validateInviteRequest({ door: '91A', mobile: '+91 98765 43210' }), null)
  assert.match(validateInviteRequest({ door: ' ', mobile: '' }) ?? '', /door number/)
  assert.match(validateInviteRequest({ door: 'x'.repeat(21), mobile: '' }) ?? '', /too long/)
  assert.match(validateInviteRequest({ door: '91A', mobile: '12345' }) ?? '', /10-digit/)
})
