// Turns one media object from graph.facebook.com into a row for instagram_save. No imports: web tests load it too.
export type Item = { type: 'IMAGE' | 'VIDEO'; url: string | null; poster: string | null }
export type Post = { id: string; media_type: string; caption: string | null; permalink: string; items: Item[]; posted_at: string }

type Media = { media_type?: string; media_url?: string; thumbnail_url?: string }
type Parent = Media & { id?: string; permalink?: string; timestamp?: string; caption?: string; children?: { data?: Media[] } }

const item = (m: Media): Item => ({
  type: m.media_type === 'VIDEO' ? 'VIDEO' : 'IMAGE', url: m.media_url ?? null, poster: m.thumbnail_url ?? null,
})

export function toPost(media: unknown): Post | null {
  const m = media as Parent | null
  const at = Date.parse(m?.timestamp ?? '')
  if (!m?.id || !m.permalink || Number.isNaN(at) || !['IMAGE', 'VIDEO', 'CAROUSEL_ALBUM'].includes(m.media_type ?? '')) return null
  const children = m.media_type === 'CAROUSEL_ALBUM' ? m.children?.data ?? [] : []
  return {
    id: m.id, media_type: m.media_type!, caption: m.caption ?? null, permalink: m.permalink,
    items: (children.length ? children : [m]).map(item), posted_at: new Date(at).toISOString(),
  }
}
