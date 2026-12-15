import test from 'node:test'
import assert from 'node:assert/strict'
import { parseIndianPhone } from './indianPhone.ts'

test('parseIndianPhone reads a mobile written the usual ways', () => {
  for (const raw of ['98450 12345', '+91 98450-12345', '919845012345', '0091 98450 12345', '(+91) 9845012345'])
    assert.deepEqual(parseIndianPhone(raw), { national: '9845012345', landline: false }, raw)
})

test('parseIndianPhone treats a trunk 0 number as a landline and drops the 0', () => {
  assert.deepEqual(parseIndianPhone('080 2345 6789'), { national: '8023456789', landline: true })
  assert.deepEqual(parseIndianPhone('+91 080 2345 6789'), { national: '8023456789', landline: true })
})

test('parseIndianPhone treats a 10 digit number not starting 6 to 9 as a landline', () => {
  assert.deepEqual(parseIndianPhone('2345 678 901'), { national: '2345678901', landline: true })
})

test('parseIndianPhone gives nothing for junk', () => {
  for (const raw of ['', '12345', 'call me', '98450 12345 ext 12']) assert.equal(parseIndianPhone(raw), null, raw)
})
