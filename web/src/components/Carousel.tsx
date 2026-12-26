import { useEffect, useRef, useState } from 'react'
import type { IgItem } from '../lib/rwa'
import { Icon } from './Icon'

/** A video plays muted while most of it is on screen; a tap turns the sound on or off. */
function Video({ url, poster, onError }: { url: string; poster: string | null; onError: () => void }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const v = ref.current
    if (!v) return
    const seen = new IntersectionObserver(([e]) => { if (e.intersectionRatio >= 0.6) v.play().catch(() => {}); else v.pause() }, { threshold: [0, 0.6] })
    seen.observe(v)
    return () => seen.disconnect()
  }, [])
  return <video ref={ref} className="ig-media" src={url} poster={poster ?? undefined} muted playsInline loop preload="metadata" onError={onError}
    onClick={(e) => { e.currentTarget.muted = !e.currentTarget.muted }} aria-label="Video, tap for sound" />
}

/** One picture or video. With no file (licensed music) or an expired link it falls back to the cover and a link. */
function Slide({ item, permalink, alt }: { item: IgItem; permalink: string; alt: string }) {
  const [failed, setFailed] = useState(false)
  const [coverFailed, setCoverFailed] = useState(false)
  if (item.url && !failed) {
    return item.type === 'VIDEO'
      ? <Video url={item.url} poster={item.poster} onError={() => setFailed(true)} />
      : <img className="ig-media" src={item.url} alt={alt} loading="lazy" onError={() => setFailed(true)} />
  }
  return (
    <a className="ig-fallback" href={permalink} target="_blank" rel="noopener noreferrer">
      {item.poster && !coverFailed && <img className="ig-media" src={item.poster} alt={alt} loading="lazy" onError={() => setCoverFailed(true)} />}
      <span>Open in Instagram</span>
    </a>
  )
}

/** The pictures of a post: swipe sideways, with a counter and dots when there is more than one. */
export default function Carousel({ items, permalink, alt }: { items: IgItem[]; permalink: string; alt: string }) {
  const [at, setAt] = useState(0)
  const track = useRef<HTMLDivElement>(null)
  // A mouse cannot swipe, so there are arrows as well.
  const go = (step: number) => { const t = track.current; t?.scrollTo({ left: (at + step) * t.clientWidth, behavior: 'smooth' }) }
  if (items.length === 0) return null
  return (
    <div className="ig-carousel">
      <div className="ig-frame">
        <div className="ig-track" ref={track} onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
          {items.map((item, i) => <div className="ig-slide" key={`${i}:${item.url}`}><Slide item={item} permalink={permalink} alt={alt} /></div>)}
        </div>
        {at > 0 && <button type="button" className="ig-arrow prev" aria-label="Previous picture" onClick={() => go(-1)}><Icon name="chevron-right" size={18} /></button>}
        {at < items.length - 1 && <button type="button" className="ig-arrow next" aria-label="Next picture" onClick={() => go(1)}><Icon name="chevron-right" size={18} /></button>}
        {items.length > 1 && <span className="ig-count">{at + 1}/{items.length}</span>}
      </div>
      {items.length > 1 && <div className="ig-dots" aria-hidden="true">{items.map((_, i) => <span key={i} className={i === at ? 'on' : ''} />)}</div>}
    </div>
  )
}
