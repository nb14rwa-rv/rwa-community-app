/** True when the user asked the OS/browser to reduce motion. False where there is no window. */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Ease-out cubic, with t clamped to 0..1. */
export function easeOutCubic(t: number): number {
  const c = Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0
  return 1 - (1 - c) ** 3
}

/** Integer value on the way to target at the given progress (0..1). Exactly target at 1. */
export function countUpValue(target: number, progress: number): number {
  if (!Number.isFinite(target)) return 0
  if (!Number.isFinite(progress) || progress <= 0) return 0
  if (progress >= 1) return Math.round(target)
  return Math.round(target * easeOutCubic(progress))
}
