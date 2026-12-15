import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ageGenderText, relativeText, telHref, whatsappChatUrl } from './memberFormat.ts'

test('ageGenderText joins age and gender, or whichever exists', () => {
  assert.equal(ageGenderText(32, 'F'), '32 F')
  assert.equal(ageGenderText(32, null), '32')
  assert.equal(ageGenderText(null, 'M'), 'M')
  assert.equal(ageGenderText(null, null), null)
  assert.equal(ageGenderText(null, '  '), null)
})

test('relativeText uses the roll wording and never "of"', () => {
  assert.equal(relativeText('Husband', 'Asha K'), "Husband's name: Asha K")
  assert.equal(relativeText('Father', 'Ravi K'), "Father's name: Ravi K")
  assert.equal(relativeText('Mother', 'Latha K'), "Mother's name: Latha K")
  assert.equal(relativeText('Other', 'Sam'), 'Other relative: Sam')
})

test('relativeText is null unless there is a name', () => {
  assert.equal(relativeText('Father', null), null)
  assert.equal(relativeText('Father', ' '), null)
  assert.equal(relativeText(null, null), null)
})

test('relativeText with a name but no or unknown type shows just a generic label', () => {
  assert.equal(relativeText(null, 'Sam'), 'Relative: Sam')
  assert.equal(relativeText('Uncle', 'Sam'), 'Relative: Sam')
})

test('telHref strips spaces and keeps the number', () => {
  assert.equal(telHref('98450 12345'), 'tel:9845012345')
  assert.equal(telHref(' +91 98450 12345 '), 'tel:+919845012345')
})

test('whatsappChatUrl opens a plain chat, adding +91 to a 10 digit number', () => {
  assert.equal(whatsappChatUrl('98450 12345'), 'https://wa.me/919845012345')
  assert.equal(whatsappChatUrl('+91 98450-12345'), 'https://wa.me/919845012345')
  assert.equal(whatsappChatUrl('919845012345'), 'https://wa.me/919845012345')
})

test('whatsappChatUrl gives nothing for a number that cannot be a mobile', () => {
  assert.equal(whatsappChatUrl('12345'), null)
  assert.equal(whatsappChatUrl(''), null)
  assert.equal(whatsappChatUrl('080 2345 6789'), null)
})
