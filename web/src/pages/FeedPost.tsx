import { Icon } from '../components/Icon'
import { RwaImage } from '../components/ImageField'
import { eventWhen, isNewPost, type FeedPost as Post } from '../lib/rwa'
import './rwa.css'

/** One post in the feed: header, full-width uncropped picture, then the words. Admins get Edit and Delete. */
export default function FeedPost({ post, now, isAdmin, onEdit, onDelete }: {
  post: Post; now: Date; isAdmin: boolean; onEdit: () => void; onDelete: () => void
}) {
  const e = post.kind === 'event' ? post.event : null
  const n = post.kind === 'notice' ? post.notice : null
  const row = e ?? n!
  const label = post.pinned ? 'Pinned notice' : e ? 'Event' : 'Notice'
  return (
    <article className={`feed-post${post.pinned ? ' pinned' : ''}`}>
      <header className="feed-head">
        <span className="feed-avatar" aria-hidden="true"><Icon name={post.pinned ? 'pin' : e ? 'calendar' : 'message-circle'} size={18} /></span>
        <span className="feed-who"><strong>{label}</strong><small className="muted">{new Date(post.created_at).toLocaleDateString('en-IN')}</small></span>
        {isNewPost(post.created_at, now) && <span className="tag feed-new">New</span>}
      </header>
      <RwaImage path={row.image_path} alt={row.title} className="feed-img" />
      <div className="feed-body">
        <h3>{row.title}</h3>
        {e && (
          <p className="feed-when"><Icon name="clock" size={16} />{eventWhen(e)}{e.place && <><Icon name="map-pin" size={16} />{e.place}</>}</p>
        )}
        {e?.note && <p>{e.note}</p>}
        {n && <p>{n.body}</p>}
        {isAdmin && (
          <div className="rwa-actions">
            <button className="secondary press" onClick={onEdit}>Edit</button>
            <button className="secondary press" onClick={onDelete}>Delete</button>
          </div>
        )}
      </div>
    </article>
  )
}
