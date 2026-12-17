import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { IMAGE_BUCKET, type ImageChange } from '../lib/rwaImages'
import { validateImageFile } from '../lib/rwa'

/** A stored RWA picture, shown through a one-hour signed link. Renders nothing when there is none or it cannot load. */
export function RwaImage({ path, alt = '', className }: { path: string | null; alt?: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    if (!path) return
    supabase.storage.from(IMAGE_BUCKET).createSignedUrl(path, 3600).then(({ data }) => { if (!cancelled) setUrl(data?.signedUrl ?? null) })
    return () => { cancelled = true }
  }, [path])
  if (!path || !url) return null
  return <img className={className} src={url} alt={alt} loading="lazy" />
}

/** Picture picker for an admin form: shows the current picture or the chosen one, lets the admin replace or remove it. */
export default function ImageField({ current, change, onChange, onError }: {
  current: string | null; change: ImageChange; onChange: (c: ImageChange) => void; onError: (m: string | null) => void
}) {
  const [preview, setPreview] = useState<string | null>(null)
  useEffect(() => {
    if (!change.file) { setPreview(null); return }
    const u = URL.createObjectURL(change.file)
    setPreview(u)
    return () => URL.revokeObjectURL(u)
  }, [change.file])
  const showCurrent = !!current && !change.remove && !change.file

  return (
    <div className="image-field">
      <span>Picture (optional)</span>
      {preview && <img className="rwa-preview" src={preview} alt="Chosen picture" />}
      {showCurrent && <RwaImage path={current} className="rwa-preview" alt="Current picture" />}
      <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => {
        const f = e.target.files?.[0] ?? null
        const problem = f ? validateImageFile(f) : null
        onError(problem)
        onChange(problem ? { file: null, remove: change.remove } : { file: f, remove: false })
      }} />
      {(showCurrent || change.file) && (
        <button type="button" className="secondary press" onClick={() => onChange({ file: null, remove: true })}>Remove picture</button>
      )}
    </div>
  )
}
