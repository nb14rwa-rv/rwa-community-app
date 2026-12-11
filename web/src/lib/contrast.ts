export type Rgba = { r: number; g: number; b: number; a: number }

export function parseColor(css: string): Rgba {
  const s = css.trim().toLowerCase()
  if (s.startsWith('#')) {
    let h = s.slice(1)
    if (h.length === 3) h = h.split('').map((c) => c + c).join('')
    if (h.length !== 6 && h.length !== 8) throw new Error(`Bad hex colour: ${css}`)
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16)
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 }
  }
  const m = /^rgba?\(([^)]+)\)$/.exec(s)
  if (!m) throw new Error(`Unsupported colour: ${css}`)
  const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number)
  if (p.length < 3 || p.some(Number.isNaN)) throw new Error(`Bad rgb colour: ${css}`)
  return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }
}

export function composite(fg: Rgba, bg: Rgba): Rgba {
  const a = fg.a + bg.a * (1 - fg.a)
  if (a === 0) return { r: 0, g: 0, b: 0, a: 0 }
  const mix = (f: number, b: number) => (f * fg.a + b * bg.a * (1 - fg.a)) / a
  return { r: mix(fg.r, bg.r), g: mix(fg.g, bg.g), b: mix(fg.b, bg.b), a }
}

function luminance(c: Rgba): number {
  const f = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b)
}

export function contrastRatio(fg: string, bg: string, backdrop = '#ffffff'): number {
  const base = composite(parseColor(bg), composite(parseColor(backdrop), { r: 255, g: 255, b: 255, a: 1 }))
  const top = composite(parseColor(fg), base)
  const l1 = luminance(top)
  const l2 = luminance(base)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}
