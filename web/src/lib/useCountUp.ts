import { useEffect, useState } from 'react'
import { countUpValue, prefersReducedMotion } from './motion.ts'

/** Counts from 0 up to target; shows target immediately under reduced motion. Exact at rest. */
export function useCountUp(target: number, durationMs = 700): number {
  const [value, setValue] = useState(() => (prefersReducedMotion() ? target : 0))

  const reduced = prefersReducedMotion()

  useEffect(() => {
    if (reduced) return
    let frame = 0
    let start: number | null = null
    const step = (now: number) => {
      if (start === null) start = now
      const progress = Math.min(1, (now - start) / durationMs)
      setValue(countUpValue(target, progress))
      if (progress < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [target, durationMs, reduced])

  return reduced ? target : value
}
