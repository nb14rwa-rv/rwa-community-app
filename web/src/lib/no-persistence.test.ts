import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const files = ['src/pages/Households.tsx', 'src/lib/useHouseholds.ts', 'src/lib/households.ts']
const banned = ['localStorage', 'sessionStorage', 'indexedDB', 'caches.', 'voter']

for (const file of files) {
  test(`${file} never persists or touches voter data`, () => {
    const text = readFileSync(file, 'utf8')
    for (const word of banned) {
      assert.ok(!text.includes(word), `${file} contains "${word}"`)
    }
  })
}
