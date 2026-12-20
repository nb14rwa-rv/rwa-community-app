import { useState } from 'react'
import { supabase } from '../lib/supabase'
import StateMessage from '../components/StateMessage'
import { useRwaRows } from '../lib/useRwaRows'
import { buildFeed, deleteErrorMessage, localToday, type EventRow, type NoticeRow } from '../lib/rwa'
import { removeImage } from '../lib/rwaImages'
import EventForm from './EventForm'
import NoticeForm from './NoticeForm'
import FeedPost from './FeedPost'
import './rwa.css'

const eventsQuery = () => supabase.from('events').select('id,title,starts_on,starts_at,ends_on,place,note,image_path,created_at,show_in_feed').limit(100)
const noticesQuery = () => supabase.from('notices').select('id,title,body,pinned,created_at,image_path').limit(100)

type Editing = { kind: 'event'; row: EventRow | null } | { kind: 'notice'; row: NoticeRow | null } | null

/** The RWA tab's feed: events and notices as posts, newest first. Only admins add, edit and delete. */
export default function RwaFeed({ isAdmin }: { isAdmin: boolean }) {
  const ev = useRwaRows<EventRow>(eventsQuery)
  const no = useRwaRows<NoticeRow>(noticesQuery)
  const [editing, setEditing] = useState<Editing>(null)
  const [now] = useState(() => new Date())
  const [message, setMessage] = useState<string | null>(null)
  const loaded = ev.rows !== null && no.rows !== null
  const posts = loaded ? buildFeed(ev.rows ?? [], no.rows ?? [], localToday()) : []
  const error = ev.error ?? no.error
  const reload = () => { ev.reload(); no.reload() }
  const done = () => { setEditing(null); reload() }

  async function remove(table: 'events' | 'notices', id: string, title: string, image: string | null) {
    if (!window.confirm(`Delete "${title}"?`)) return
    const { error: err } = await supabase.from(table).delete().eq('id', id)
    if (err) { setMessage(deleteErrorMessage(table, err)); return }
    await removeImage(image)
    setMessage(null); reload()
  }

  return (
    <section className="feed" aria-label="Events and notices">
      {isAdmin && editing === null && (
        <div className="row feed-add">
          <button className="btn-icon press" onClick={() => setEditing({ kind: 'event', row: null })}>Add an event</button>
          <button className="btn-icon press" onClick={() => setEditing({ kind: 'notice', row: null })}>Add a notice</button>
        </div>
      )}
      {isAdmin && editing?.kind === 'event' && <EventForm current={editing.row} onDone={done} onCancel={() => setEditing(null)} />}
      {isAdmin && editing?.kind === 'notice' && <NoticeForm current={editing.row} onDone={done} onCancel={() => setEditing(null)} />}
      {message && <p className="error form-error" role="alert">{message}</p>}
      {error && <StateMessage kind="error" message={error} onRetry={reload} />}
      {loaded && posts.length === 0 && !error && <StateMessage kind="empty" message="Nothing posted yet. Events and notices from the committee will show here." />}
      {posts.map((p) => (
        <FeedPost key={p.key} post={p} now={now} isAdmin={isAdmin}
          onEdit={() => setEditing(p.kind === 'event' ? { kind: 'event', row: p.event } : { kind: 'notice', row: p.notice })}
          onDelete={() => (p.kind === 'event'
            ? remove('events', p.event.id, p.event.title, p.event.image_path)
            : remove('notices', p.notice.id, p.notice.title, p.notice.image_path))} />
      ))}
    </section>
  )
}
