import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import StateMessage from '../components/StateMessage'
import { useRwaRows } from '../lib/useRwaRows'
import { buildFeed, deleteErrorMessage, localToday, MAX_IG_POSTS, type EventRow, type IgRow, type NoticeRow } from '../lib/rwa'
import { removeImage } from '../lib/rwaImages'
import EventForm from './EventForm'
import NoticeForm from './NoticeForm'
import FeedPost from './FeedPost'
import './rwa.css'

const eventsQuery = () => supabase.from('events').select('id,title,starts_on,starts_at,ends_on,place,note,image_path,created_at,show_in_feed').limit(100)
const noticesQuery = () => supabase.from('notices').select('id,title,body,pinned,created_at,image_path').limit(100)
const igQuery = () => supabase.from('instagram_posts').select('id,caption,permalink,items,posted_at,hidden').order('posted_at', { ascending: false }).limit(MAX_IG_POSTS)
const accountQuery = () => supabase.from('instagram_account').select('username,avatar_url')

type Status = { disconnected: boolean; last_ok_at: string | null }
type Editing = { kind: 'event'; row: EventRow | null } | { kind: 'notice'; row: NoticeRow | null } | null

/** The RWA tab's feed: events, notices and Instagram posts, newest first. Only admins add, edit, delete and hide. */
export default function RwaFeed({ isAdmin }: { isAdmin: boolean }) {
  const ev = useRwaRows<EventRow>(eventsQuery)
  const no = useRwaRows<NoticeRow>(noticesQuery)
  // Instagram is an extra: if it cannot be read or synced, events and notices still show.
  const ig = useRwaRows<IgRow>(igQuery)
  const acc = useRwaRows<{ username: string | null; avatar_url: string | null }>(accountQuery)
  const reloadIg = ig.reload
  const reloadAcc = acc.reload
  const [status, setStatus] = useState<Status | null>(null)
  const [synced, setSynced] = useState(0)
  useEffect(() => {
    supabase.functions.invoke('instagram-sync', { method: 'POST' }).then(({ data }) => {
      if (!data?.ran) return
      setSynced((n) => n + 1)
      if (data.ok) { reloadIg(); reloadAcc() }
    })
  }, [reloadIg, reloadAcc])
  useEffect(() => {
    if (!isAdmin) return
    supabase.rpc('instagram_status').then(({ data }) => setStatus((data as Status[] | null)?.[0] ?? null))
  }, [isAdmin, synced])
  const account = acc.rows?.[0] ? { name: acc.rows[0].username ?? '', avatarUrl: acc.rows[0].avatar_url } : undefined
  const [editing, setEditing] = useState<Editing>(null)
  const [now] = useState(() => new Date())
  const [message, setMessage] = useState<string | null>(null)
  const loaded = ev.rows !== null && no.rows !== null && ig.rows !== null
  const posts = loaded ? buildFeed(ev.rows ?? [], no.rows ?? [], localToday(), ig.rows ?? []) : []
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

  async function hide(id: string, hidden: boolean) {
    const { error: err } = await supabase.rpc('set_instagram_hidden', { p_id: id, p_hidden: hidden })
    setMessage(err ? err.message : null)
    if (!err) reloadIg()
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
      {isAdmin && status?.disconnected && (
        <p className="error" role="alert">
          Instagram disconnected, reconnect.{status.last_ok_at && ` Last updated ${new Date(status.last_ok_at).toLocaleString('en-IN')}.`}
        </p>
      )}
      {message && <p className="error form-error" role="alert">{message}</p>}
      {error && <StateMessage kind="error" message={error} onRetry={reload} />}
      {loaded && posts.length === 0 && !error && <StateMessage kind="empty" message="Nothing posted yet. Events and notices from the committee will show here." />}
      {posts.map((p) => (
        <FeedPost key={p.key} post={p} now={now} isAdmin={isAdmin} account={account}
          onHide={() => { if (p.kind === 'instagram') hide(p.ig.id, !p.ig.hidden) }}
          onEdit={() => {
            if (p.kind === 'event') setEditing({ kind: 'event', row: p.event })
            else if (p.kind === 'notice') setEditing({ kind: 'notice', row: p.notice })
          }}
          onDelete={() => {
            if (p.kind === 'event') remove('events', p.event.id, p.event.title, p.event.image_path)
            else if (p.kind === 'notice') remove('notices', p.notice.id, p.notice.title, p.notice.image_path)
          }} />
      ))}
    </section>
  )
}
