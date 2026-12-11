// Guard rails for the glass UI: motion, blur, radius and icon accessibility rules.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, relative } from 'node:path'

const SRC = fileURLToPath(new URL('..', import.meta.url))

function walk(dir: string, ext: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, ext, out)
    else if (p.endsWith(ext)) out.push(p)
  }
  return out
}
const rel = (p: string) => relative(SRC, p).replace(/\\/g, '/')

// ---------- CSS helpers ----------
type Rule = { selector: string; decls: Record<string, string[]>; context: string; file: string }
type Keyframes = { name: string; props: Set<string>; file: string }

function parseDecls(body: string): Record<string, string[]> {
  const decls: Record<string, string[]> = {}
  for (const part of body.split(';')) {
    const i = part.indexOf(':')
    if (i < 0) continue
    const prop = part.slice(0, i).trim().toLowerCase()
    if (!prop) continue
    ;(decls[prop] ||= []).push(part.slice(i + 1).trim())
  }
  return decls
}

function parseCss(text: string, file: string, context = '', rules: Rule[] = [], kfs: Keyframes[] = []) {
  let s = text.replace(/\/\*[\s\S]*?\*\//g, '')
  let i = 0
  while (i < s.length) {
    const open = s.indexOf('{', i)
    if (open < 0) break
    const prelude = s.slice(i, open).trim()
    let depth = 1
    let j = open + 1
    while (j < s.length && depth > 0) {
      if (s[j] === '{') depth++
      else if (s[j] === '}') depth--
      j++
    }
    const body = s.slice(open + 1, j - 1)
    if (/^@keyframes\b/i.test(prelude)) {
      const props = new Set<string>()
      const inner = body
      let k = 0
      while (k < inner.length) {
        const o = inner.indexOf('{', k)
        if (o < 0) break
        const c = inner.indexOf('}', o)
        for (const p of Object.keys(parseDecls(inner.slice(o + 1, c)))) props.add(p)
        k = c + 1
      }
      kfs.push({ name: prelude.replace(/^@keyframes\s+/i, ''), props, file })
    } else if (prelude.startsWith('@')) {
      parseCss(body, file, `${context} ${prelude}`.trim(), rules, kfs)
    } else {
      rules.push({ selector: prelude, decls: parseDecls(body), context, file })
    }
    i = j
  }
  return { rules, kfs }
}

// Load order matters for the fallback check: theme.css, then index.css, then the rest.
const cssFiles = walk(SRC, '.css').sort((a, b) => {
  const order = (p: string) => (p.endsWith('theme.css') ? 0 : p.endsWith('index.css') ? 1 : 2)
  return order(a) - order(b) || a.localeCompare(b)
})
const parsed = cssFiles.map((f) => ({ file: f, ...parseCss(readFileSync(f, 'utf8'), rel(f)) }))
const allRules = parsed.flatMap((p) => p.rules)
const allKeyframes = parsed.flatMap((p) => p.kfs)
const themeCss = readFileSync(join(SRC, 'theme.css'), 'utf8')

const selectors = (r: Rule) => r.selector.split(',').map((s) => s.trim())
const isFallback = (r: Rule) => /@supports\s+not\s*\(\s*(-webkit-)?backdrop-filter/i.test(r.context)

// ---------- 1. reduced motion ----------
test('theme.css has the global prefers-reduced-motion block', () => {
  const rule = allRules.find(
    (r) => r.file === 'theme.css' && /prefers-reduced-motion:\s*reduce/.test(r.context) && selectors(r).includes('*'),
  )
  assert.ok(rule, 'theme.css: missing "@media (prefers-reduced-motion: reduce) { *, ... }" block')
  assert.match(rule.decls['animation']?.[0] ?? '', /^none\s*!important$/, 'theme.css: reduced-motion must set animation: none !important')
  assert.match(rule.decls['transition']?.[0] ?? '', /^none\s*!important$/, 'theme.css: reduced-motion must set transition: none !important')
})

// ---------- 2 + 3. backdrop-filter ----------
// Allow-list: selectors that really declare backdrop-filter today.
const BLUR_ALLOWED = new Set(['header', '.glass', '.glass-hero', '.search-bar'])

test('backdrop-filter is only declared on allowed selectors', () => {
  for (const r of allRules) {
    for (const prop of ['backdrop-filter', '-webkit-backdrop-filter']) {
      for (const v of r.decls[prop] ?? []) {
        if (isFallback(r) && v === 'none') continue
        for (const sel of selectors(r)) {
          assert.ok(BLUR_ALLOWED.has(sel), `${r.file}: selector "${sel}" declares ${prop}: ${v} but is not in the allow-list [${[...BLUR_ALLOWED]}]`)
        }
      }
    }
  }
})

test('every blurred selector has an @supports not (backdrop-filter fallback in the same or a later file', () => {
  const fileIndex = (f: string) => parsed.findIndex((p) => rel(p.file) === f)
  for (const r of allRules) {
    if (isFallback(r)) continue
    if (!(r.decls['backdrop-filter'] ?? []).some((v) => v !== 'none')) continue
    for (const sel of selectors(r)) {
      const ok = allRules.some(
        (f) => isFallback(f) && selectors(f).includes(sel) && fileIndex(f.file) >= fileIndex(r.file),
      )
      assert.ok(ok, `${r.file}: selector "${sel}" has backdrop-filter but no "@supports not (backdrop-filter" fallback in the same or a later-loaded file`)
    }
  }
})

// ---------- 4. border-radius ----------
const MAX_RADIUS = 12
// Allow-list for 50% / pill radii. Empty today: no selector uses them. Add a selector with a reason if one legitimately must.
const ROUND_ALLOWED = new Set<string>([])

function resolveVar(name: string): string | undefined {
  const m = themeCss.match(new RegExp(`${name.replace(/[-]/g, '\\-')}\\s*:\\s*([^;]+);`))
  return m?.[1].trim()
}

export function radiusProblems(value: string, selector: string): string[] {
  const problems: string[] = []
  const v = value.replace(/!important/i, '').replace(/var\(\s*(--[\w-]+)\s*(?:,[^)]*)?\)/g, (_m, n) => resolveVar(n) ?? `UNRESOLVED(${n})`)
  for (const tok of v.split(/[\s/]+/).filter(Boolean)) {
    if (/^UNRESOLVED/.test(tok)) { problems.push(`unresolvable ${tok}`); continue }
    const m = tok.match(/^(-?[\d.]+)(px|rem|em|%)?$/)
    if (!m) { problems.push(`unparseable token "${tok}"`); continue }
    const n = parseFloat(m[1])
    if (n === 0) continue
    const unit = m[2] ?? 'px'
    if (unit === '%') {
      if (!ROUND_ALLOWED.has(selector)) problems.push(`${tok} (percentage radius on a selector not in the round allow-list)`)
      continue
    }
    const px = unit === 'px' ? n : n * 16
    if (px > MAX_RADIUS) {
      if (px >= 999 && ROUND_ALLOWED.has(selector)) continue
      problems.push(`${tok} = ${px}px exceeds ${MAX_RADIUS}px`)
    }
  }
  return problems
}

test('no border-radius above 12px', () => {
  for (const r of allRules) {
    for (const prop of ['border-radius', 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius', 'border-bottom-right-radius']) {
      for (const v of r.decls[prop] ?? []) {
        for (const sel of selectors(r)) {
          const p = radiusProblems(v, sel)
          assert.deepEqual(p, [], `${r.file}: selector "${sel}" ${prop}: ${v} -> ${p.join('; ')}`)
        }
      }
    }
  }
})

test('radiusProblems catches big, percentage and unknown-var radii', () => {
  assert.deepEqual(radiusProblems('var(--r-card)', '.x'), [])
  assert.deepEqual(radiusProblems('8px 12px 0 4px', '.x'), [])
  assert.equal(radiusProblems('16px', '.x').length, 1)
  assert.equal(radiusProblems('4px / 24px', '.x').length, 1)
  assert.equal(radiusProblems('50%', '.x').length, 1)
  assert.equal(radiusProblems('var(--nope)', '.x').length, 1)
})

// ---------- 5. transitions and keyframes ----------
test('no "transition: all" anywhere', () => {
  for (const r of allRules) {
    for (const prop of ['transition', 'transition-property']) {
      for (const v of r.decls[prop] ?? []) {
        assert.ok(!/(^|[\s,])all(\s|,|$)/.test(v), `${r.file}: selector "${r.selector}" uses ${prop}: ${v}`)
      }
    }
  }
})

test('keyframes animate only compositor-friendly properties', () => {
  const allowed = new Set(['transform', 'opacity', 'stroke-dashoffset'])
  // Not used in keyframes today; allowed only inside icons.css if it ever is.
  const iconsOnly = new Set(['stroke-dasharray'])
  assert.ok(allKeyframes.length > 0, 'no @keyframes found at all: parser broken?')
  for (const k of allKeyframes) {
    for (const p of k.props) {
      const ok = allowed.has(p) || (iconsOnly.has(p) && k.file.endsWith('icons.css'))
      assert.ok(ok, `${k.file}: @keyframes ${k.name} animates "${p}" (only transform, opacity, stroke-dashoffset are allowed)`)
    }
  }
})

// ---------- 6. Icon accessibility ----------
type JsxElement = { tag: string; open: string; inner: string }

// Scan <button ...>...</button> and <a ...>...</a>, skipping balanced {} inside the opening tag.
export function findElements(src: string, tags = ['button', 'a']): JsxElement[] {
  const out: JsxElement[] = []
  for (const tag of tags) {
    const re = new RegExp(`<${tag}(?=[\\s>])`, 'g')
    let m: RegExpExecArray | null
    while ((m = re.exec(src))) {
      let i = m.index + m[0].length
      let depth = 0
      let selfClosing = false
      for (; i < src.length; i++) {
        const c = src[i]
        if (c === '{') depth++
        else if (c === '}') depth--
        else if (c === '>' && depth === 0) { selfClosing = src[i - 1] === '/'; break }
      }
      const open = src.slice(m.index, i + 1)
      if (selfClosing) continue
      const end = src.indexOf(`</${tag}>`, i)
      if (end < 0) continue
      out.push({ tag, open, inner: src.slice(i + 1, end) })
    }
  }
  return out
}

export function iconOnlyWithoutLabel(src: string): JsxElement[] {
  return findElements(src).filter((el) => {
    const stripped = el.inner.replace(/<Icon\b[^>]*\/>/g, '').trim()
    const hasIcon = /<Icon\b/.test(el.inner)
    const onlyIcon = hasIcon && stripped === ''
    if (!onlyIcon) return false
    return !/\baria-label\s*=/.test(el.open) && !/visually-hidden/.test(el.inner)
  })
}

test('Icon component is decorative by default', () => {
  const src = readFileSync(join(SRC, 'components/Icon.tsx'), 'utf8')
  assert.match(src, /aria-hidden="true"/, 'components/Icon.tsx: <svg> must set aria-hidden="true"')
})

test('Icon-only buttons and links have an aria-label', () => {
  for (const f of walk(SRC, '.tsx')) {
    const src = readFileSync(f, 'utf8')
    if (!/<Icon\b/.test(src)) continue
    assert.ok(!/<Icon\b[^>]*aria-hidden\s*=\s*\{?["']?false/.test(src), `${rel(f)}: an <Icon> overrides aria-hidden to false`)
    const bad = iconOnlyWithoutLabel(src)
    assert.deepEqual(bad.map((b) => b.open), [], `${rel(f)}: icon-only <button>/<a> without aria-label`)
  }
})

test('iconOnlyWithoutLabel flags unlabeled icon-only controls and passes the safe ones', () => {
  assert.equal(iconOnlyWithoutLabel('<button onClick={() => { go() }}><Icon name="x" /></button>').length, 1)
  assert.equal(iconOnlyWithoutLabel('<a href="/x">\n  <Icon name="x" size={20} />\n</a>').length, 1)
  assert.equal(iconOnlyWithoutLabel('<button aria-label="Close" onClick={() => { go() }}><Icon name="x" /></button>').length, 0)
  assert.equal(iconOnlyWithoutLabel('<button><Icon name="x" /><span className="visually-hidden">Close</span></button>').length, 0)
  assert.equal(iconOnlyWithoutLabel('<button><Icon name="x" /> Close</button>').length, 0)
})
