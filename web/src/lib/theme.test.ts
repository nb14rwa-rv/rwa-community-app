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
  ['--accent', '--surface-fill'], ['--accent', '--glass-fill'],
  ['--good', '--surface-fill'], ['--bad', '--surface-fill'], ['--warn', '--surface-fill'],
  ['--good', '--glass-fill'], ['--bad', '--glass-fill'], ['--warn', '--glass-fill'],
  ['--accent-ink', '--accent'],
  ['--ink', '--glass-fill-strong'], ['--accent', '--glass-fill-strong'],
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

test('.tag text (--warn) on its #fff4d6 background is at least 4.5:1', () => {
  assert.ok(contrastRatio(tokens['--warn'], '#fff4d6', darkest) >= 4.5)
})

// Solid fallbacks must win the cascade (theme.css loads first, then index.css).
const indexCss = readFileSync('src/index.css', 'utf8')
const sheets = [css, indexCss].join('\n')
const SUP = /@supports not \(backdrop-filter: blur\(1px\)\)\s*\{/g

function split(src: string): { plain: string; sup: string; supStart: number } {
  // returns CSS outside @supports-not blocks, and the blocks' text
  let plain = ''
  let sup = ''
  let i = 0
  let first = -1
  SUP.lastIndex = 0
  for (let m = SUP.exec(src); m; m = SUP.exec(src)) {
    let depth = 1
    let j = m.index + m[0].length
    while (depth > 0 && j < src.length) { if (src[j] === '{') depth++; else if (src[j] === '}') depth--; j++ }
    plain += src.slice(i, m.index)
    sup += src.slice(m.index, j)
    if (first < 0) first = plain.length
    i = j
    SUP.lastIndex = j
  }
  plain += src.slice(i)
  return { plain, sup, supStart: first }
}

for (const sel of ['header', '.search-bar', '.glass', '.glass-hero']) {
  test(`${sel}: solid @supports fallback is not overridden by a later background`, () => {
    // Per-file check of order, plus: fallback must live in the last file that sets the selector's background.
    const files = [css, indexCss]
    let lastFileWithBg = -1
    files.forEach((f, k) => {
      const { plain } = split(f)
      if (new RegExp('(^|[}\\s,])' + sel.replace('.', '\\.') + '[^{}]*\\{[^}]*\\bbackground\\s*:', 'm').test(plain)) lastFileWithBg = k
    })
    assert.ok(lastFileWithBg >= 0, `${sel} has no plain background rule`)
    const { sup } = split(files[lastFileWithBg])
    const block = new RegExp('(^|[\\s,{])' + sel.replace('.', '\\.') + '\\s*[,{][^}]*background\\s*:\\s*rgba\\(255, 255, 255, 0\\.94\\)').test(sup)
    assert.ok(block, `${sel}: no 94% white @supports fallback in the last file defining its background`)
    // In that file, no plain rule for the selector may follow the @supports block.
    const src = files[lastFileWithBg]
    const end = src.lastIndexOf('}', src.search(SUP) + 1) // not used; position check below
    void end
    const supPos = src.search(SUP)
    const after = src.slice(supPos).replace(/@supports not[^{]*\{(?:[^{}]|\{[^{}]*\})*\}/, '')
    const later = new RegExp('(^|[}\\s,])' + sel.replace('.', '\\.') + '[^{}]*\\{[^}]*\\bbackground\\s*:', 'm').test(after)
    assert.ok(!later, `${sel}: a plain background rule appears after the @supports fallback`)
  })
}
void sheets

test('.rise does not hold its end state, so .press:active can still apply', () => {
  const rule = css.match(/\.rise\s*\{[^}]*\}/)?.[0] ?? ''
  assert.ok(rule.includes('animation:'), '.rise rule not found')
  assert.ok(!/\b(forwards|both)\b/.test(rule), '.rise must not use forwards/both fill mode')
})
