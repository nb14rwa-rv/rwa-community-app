import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { contrastRatio, parseColor, composite } from './contrast.ts'

const css = readFileSync('src/theme.css', 'utf8')
const rootBlock = /:root\s*\{([^}]*)\}/.exec(css)
assert.ok(rootBlock, 'theme.css has a :root block')
const tokens: Record<string, string> = {}
for (const m of rootBlock[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) tokens[m[1]] = m[2].trim()

function lum(c: string): number {
  const { r, g, b } = parseColor(c)
  const f = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}
const darkest = ['--aurora-1', '--aurora-2', '--aurora-3'].map((n) => tokens[n]).sort((a, b) => lum(a) - lum(b))[0]

const names = [
  '--ink', '--muted', '--accent', '--accent-ink', '--good', '--bad', '--warn', '--bg', '--card', '--line',
  '--glass-fill', '--glass-fill-strong', '--glass-border', '--glass-shadow', '--glass-blur',
  '--surface-fill', '--surface-shadow', '--r-card', '--r-ctl', '--dur-fast', '--dur-med', '--ease-spring',
  '--aurora-1', '--aurora-2', '--aurora-3',
]
test('every required token is defined in :root', () => {
  for (const n of names) assert.ok(tokens[n], `${n} missing`)
  assert.equal(tokens['--r-card'], '12px')
  assert.equal(tokens['--r-ctl'], '8px')
})

const pairs: [string, string][] = [
  ['--ink', '--surface-fill'], ['--ink', '--glass-fill'],
  ['--muted', '--surface-fill'], ['--muted', '--glass-fill'],
  ['--accent', '--surface-fill'],
  ['--good', '--surface-fill'], ['--bad', '--surface-fill'], ['--warn', '--surface-fill'],
  ['--accent-ink', '--accent'],
]
for (const [fg, bg] of pairs) {
  test(`${fg} on ${bg} over the darkest aurora stop is at least 4.5:1`, () => {
    // opaque backgrounds (--accent) ignore the backdrop automatically
    const r = contrastRatio(tokens[fg], tokens[bg], darkest)
    assert.ok(r >= 4.5, `${fg} ${tokens[fg]} on ${bg} ${tokens[bg]} over ${darkest} = ${r.toFixed(2)}`)
  })
}

test('composite is exported for tokens with alpha', () => {
  const c = composite(parseColor(tokens['--surface-fill']), parseColor(darkest))
  assert.equal(c.a, 1)
})
