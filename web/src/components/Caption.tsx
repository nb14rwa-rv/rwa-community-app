import { useEffect, useRef, useState, type ReactNode } from 'react'

/** Instagram-style caption: two lines, then "more". The button shows only when something is actually cut off. */
export default function Caption({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLParagraphElement>(null)
  const [open, setOpen] = useState(false)
  const [cut, setCut] = useState(false)
  useEffect(() => {
    const p = ref.current
    if (!p || open) return
    const measure = () => setCut(p.scrollHeight > p.clientHeight + 1)
    const size = new ResizeObserver(measure)
    size.observe(p)
    return () => size.disconnect()
  }, [open, children])
  return (
    <div>
      <p ref={ref} className={open ? 'ig-caption' : 'ig-caption clamp'}>{children}</p>
      {cut && !open && <button type="button" className="link ig-more" onClick={() => setOpen(true)}>more</button>}
    </div>
  )
}
