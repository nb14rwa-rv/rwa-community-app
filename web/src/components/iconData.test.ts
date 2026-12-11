import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { icons, iconNames } from './iconData.ts'

const required = [
  'house', 'user-round', 'book-user', 'layout-dashboard', 'shield-check', 'indian-rupee',
  'qr-code', 'search', 'search-x', 'x', 'log-out', 'log-in', 'arrow-left', 'chevron-right',
  'map-pin', 'user', 'star', 'users', 'phone', 'calendar', 'circle-check', 'clock', 'receipt',
  'external-link', 'copy', 'check', 'badge-check', 'key-round', 'list-checks', 'message-circle',
  'chart-column', 'pin', 'inbox', 'wifi-off', 'triangle-alert', 'refresh-cw', 'lock',
]

test('every required icon is present in icons and iconNames', () => {
  for (const name of required) {
    assert.ok(name in icons, `icons is missing ${name}`)
    assert.ok((iconNames as readonly string[]).includes(name), `iconNames is missing ${name}`)
  }
})

test('iconNames has no duplicates', () => {
  assert.equal(new Set(iconNames).size, iconNames.length)
})

test('every icon has at least one shape', () => {
  for (const name of iconNames) {
    assert.ok(icons[name].length > 0, `${name} has no shapes`)
  }
})

test('every path has a non-empty d string', () => {
  for (const name of iconNames) {
    for (const shape of icons[name]) {
      if (shape.tag === 'path') {
        assert.equal(typeof shape.attrs.d, 'string', `${name} path d`)
        assert.ok(String(shape.attrs.d).trim().length > 0, `${name} path d is empty`)
      }
    }
  }
})

test('licence file exists and credits Lucide under ISC', () => {
  const file = 'src/components/ICONS-LICENSE.txt'
  assert.ok(existsSync(file))
  const text = readFileSync(file, 'utf8')
  assert.ok(text.includes('ISC'))
  assert.ok(text.includes('Lucide'))
})
