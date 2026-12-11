import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keyboardOpen, isTextField } from './keyboard.ts'

const base = { focusedIsField: true, vvHeight: 400, innerHeight: 800, vvScale: 1 }

test('keyboard height drop with a focused text field is open', () => {
  assert.equal(keyboardOpen(base), true)
})
test('pinch-zoomed and focused is not a keyboard', () => {
  assert.equal(keyboardOpen({ ...base, vvScale: 2 }), false)
})
test('no focused field is not a keyboard', () => {
  assert.equal(keyboardOpen({ ...base, focusedIsField: false }), false)
})
test('small viewport change is not a keyboard', () => {
  assert.equal(keyboardOpen({ ...base, vvHeight: 760 }), false)
})
test('visualViewport unavailable is never open', () => {
  assert.equal(keyboardOpen({ ...base, vvHeight: null }), false)
})
test('isTextField', () => {
  assert.equal(isTextField({ tagName: 'INPUT', type: 'text' }), true)
  assert.equal(isTextField({ tagName: 'input', type: 'search' }), true)
  assert.equal(isTextField({ tagName: 'INPUT' }), true)
  assert.equal(isTextField({ tagName: 'INPUT', type: 'checkbox' }), false)
  assert.equal(isTextField({ tagName: 'INPUT', type: 'submit' }), false)
  assert.equal(isTextField({ tagName: 'TEXTAREA' }), true)
  assert.equal(isTextField({ tagName: 'SELECT' }), true)
  assert.equal(isTextField({ tagName: 'DIV', isContentEditable: true }), true)
  assert.equal(isTextField({ tagName: 'BUTTON' }), false)
  assert.equal(isTextField(null), false)
})
