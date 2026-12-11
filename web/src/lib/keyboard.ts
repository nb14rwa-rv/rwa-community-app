export type FocusShape = { tagName: string; type?: string; isContentEditable?: boolean }

const NO_KEYBOARD_INPUTS = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'range', 'color', 'image', 'hidden'])

// True for focused elements that bring up an on-screen keyboard.
export function isTextField(el: FocusShape | null | undefined): boolean {
  if (!el) return false
  if (el.isContentEditable) return true
  const tag = el.tagName.toUpperCase()
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (tag === 'INPUT') return !NO_KEYBOARD_INPUTS.has((el.type ?? 'text').toLowerCase())
  return false
}

// The keyboard counts as open only when a text field is focused, the visual viewport has clearly
// shrunk, and the page is not pinch-zoomed (zoom also shrinks visualViewport.height).
export function keyboardOpen(o: {
  focusedIsField: boolean
  vvHeight: number | null
  innerHeight: number
  vvScale: number
}): boolean {
  if (o.vvHeight === null || !o.focusedIsField) return false
  if (o.vvScale > 1.01) return false
  return o.vvHeight < o.innerHeight - 120
}
