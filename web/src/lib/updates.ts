// Keep installed copies current. The service worker downloads a new version in the background; these helpers make
// sure we (1) go and look for one when the app comes back to the foreground, and (2) reload into it, but never
// while someone is typing in a form field.

type Listener = () => void
type Target = {
  addEventListener: (type: string, fn: Listener) => void
  removeEventListener: (type: string, fn: Listener) => void
}
export type DocLike = Target & { visibilityState?: string; activeElement?: { tagName?: string } | null }
export type WinLike = Target & { location: { reload: () => void } }

/** True unless the user is in the middle of typing. */
export function canReloadNow(activeTag: string | null | undefined): boolean {
  return !(activeTag && /^(INPUT|TEXTAREA|SELECT)$/i.test(activeTag))
}

/** Ask the browser to check for a new service worker: when the app is shown again, when back online, and on a timer. */
export function watchForUpdates(
  reg: { update: () => Promise<unknown> },
  opts: { doc?: DocLike; win?: Target; everyMs?: number; setTimer?: typeof setInterval; clearTimer?: typeof clearInterval } = {},
): () => void {
  const doc = opts.doc ?? document
  const win = opts.win ?? window
  const setTimer = opts.setTimer ?? setInterval
  const clearTimer = opts.clearTimer ?? clearInterval
  const check = () => { Promise.resolve(reg.update()).catch(() => { /* offline: try again later */ }) }
  const onVisible = () => { if (doc.visibilityState === 'visible') check() }
  doc.addEventListener('visibilitychange', onVisible)
  win.addEventListener('online', check)
  const id = setTimer(check, opts.everyMs ?? 30 * 60 * 1000)
  return () => {
    doc.removeEventListener('visibilitychange', onVisible)
    win.removeEventListener('online', check)
    clearTimer(id)
  }
}

/** Reload now, or as soon as the user stops typing / leaves the app, so a form in progress is not lost. */
export function reloadWhenSafe(opts: { doc?: DocLike; win?: WinLike } = {}): void {
  const doc = opts.doc ?? document
  const win = opts.win ?? window
  if (canReloadNow(doc.activeElement?.tagName)) { win.location.reload(); return }
  let done = false
  const go = () => {
    if (done) return
    done = true
    doc.removeEventListener('focusout', onFocusOut)
    doc.removeEventListener('visibilitychange', onHide)
    win.location.reload()
  }
  const onFocusOut = () => { setTimeout(() => { if (canReloadNow(doc.activeElement?.tagName)) go() }, 300) }
  const onHide = () => { if (doc.visibilityState === 'hidden') go() }
  doc.addEventListener('focusout', onFocusOut)
  doc.addEventListener('visibilitychange', onHide)
}
