import { Icon } from '../components/Icon'
import { RwaImage } from '../components/ImageField'
import Caption from '../components/Caption'
import Carousel from '../components/Carousel'
import type { IconName } from '../components/iconData'
import { eventWhen, isNewPost, type FeedPost as Post } from '../lib/rwa'
import './rwa.css'

export type Account = { name: string; avatarUrl: string | null }

const IG_ACTIONS: { icon: IconName; label: string }[] = [
  { icon: 'heart', label: 'Like on Instagram' },
  { icon: 'message-circle', label: 'Comment on Instagram' },
  { icon: 'send', label: 'Share on Instagram' },
  { icon: 'bookmark', label: 'Save on Instagram' },
]

/** One post, laid out like Instagram: header, edge-to-edge media, then the words. Admins get a "..." menu. */
export default function FeedPost({ post, now, isAdmin, account, onEdit, onDelete, onHide }: {
  post: Post; now: Date; isAdmin: boolean; account?: Account; onEdit?: () => void; onDelete?: () => void; onHide?: () => void
}) {
  const e = post.kind === 'event' ? post.event : null
  const n = post.kind === 'notice' ? post.notice : null
  const ig = post.kind === 'instagram' ? post.ig : null
  const name = account?.name || 'RWA'
  const label = post.pinned ? 'Pinned notice' : e ? 'Event' : n ? 'Notice' : null
  return (
    <article className={`feed-post${post.pinned ? ' pinned' : ''}`}>
      <header className="feed-head">
        {account?.avatarUrl
          ? <img className="feed-avatar" src={account.avatarUrl} alt="" />
          : <span className="feed-avatar" aria-hidden="true"><Icon name={post.pinned ? 'pin' : e ? 'calendar' : 'message-circle'} size={14} /></span>}
        <span className="feed-who"><strong>{name}</strong>{label && <small className="muted">{label}</small>}</span>
        {ig?.hidden && <span className="tag feed-new">Hidden</span>}
        {!ig && isNewPost(post.created_at, now) && <span className="tag feed-new">New</span>}
        {isAdmin && !ig && onEdit && onDelete && (
          <details className="feed-menu">
            <summary aria-label="Post options">···</summary>
            <div>
              <button type="button" className="secondary press" onClick={onEdit}>Edit</button>
              <button type="button" className="secondary press" onClick={onDelete}>Delete</button>
            </div>
          </details>
        )}
        {isAdmin && ig && onHide && (
          <details className="feed-menu">
            <summary aria-label="Post options">···</summary>
            <div>
              <button type="button" className="secondary press" onClick={onHide}>{ig.hidden ? 'Unhide' : 'Hide'}</button>
            </div>
          </details>
        )}
      </header>

      {ig
        ? <Carousel items={ig.items} permalink={ig.permalink} alt={ig.caption ?? 'Instagram post'} />
        : <RwaImage path={(e ?? n!).image_path} alt={(e ?? n!).title} className="feed-img" />}

      {ig && (
        <div className="ig-actions">
          {IG_ACTIONS.map((a) => (
            <a key={a.icon} href={ig.permalink} target="_blank" rel="noopener noreferrer" aria-label={a.label}><Icon name={a.icon} /></a>
          ))}
        </div>
      )}

      <div className="feed-body">
        {ig?.caption && <Caption><strong>{name}</strong> {ig.caption}</Caption>}
        {!ig && <h3>{(e ?? n!).title}</h3>}
        {e && (
          <p className="feed-when"><Icon name="clock" size={16} />{eventWhen(e)}{e.place && <><Icon name="map-pin" size={16} />{e.place}</>}</p>
        )}
        {e?.note && <Caption>{e.note}</Caption>}
        {n && <Caption>{n.body}</Caption>}
        <small className="muted">
          {new Date(post.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
          {ig && <> · <a href={ig.permalink} target="_blank" rel="noopener noreferrer">Open in Instagram</a></>}
        </small>
      </div>
    </article>
  )
}
