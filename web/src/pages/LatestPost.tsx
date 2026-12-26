import { useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import { useRwaRows } from '../lib/useRwaRows'
import { buildFeed, isNewPost, localToday, type EventRow, type NoticeRow } from '../lib/rwa'
import './rwa.css'

const eventsQuery = () => supabase.from('events').select('id,title,starts_on,starts_at,ends_on,place,note,image_path,created_at,show_in_feed').limit(50)
const noticesQuery = () => supabase.from('notices').select('id,title,body,pinned,created_at,image_path').limit(50)

/** Home: one line pointing at the newest live post on the RWA tab. Nothing when there is none. */
export default function LatestPost() {
  const ev = useRwaRows<EventRow>(eventsQuery)
  const no = useRwaRows<NoticeRow>(noticesQuery)
  const [now] = useState(() => new Date())
  if (ev.rows === null || no.rows === null) return null
  const latest = buildFeed(ev.rows, no.rows, localToday()).filter((p) => p.kind !== 'instagram').sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
  if (!latest) return null
  const title = latest.kind === 'event' ? latest.event.title : latest.notice.title
  return (
    <Link to="/rwa" className="latest-post press">
      <Icon name={latest.kind === 'event' ? 'calendar' : 'message-circle'} size={20} />
      <span><small className="muted">Latest from the committee</small><strong>{title}</strong></span>
      {isNewPost(latest.created_at, now) && <span className="tag">New</span>}
      <Icon name="chevron-right" size={18} className="latest-chev" />
    </Link>
  )
}
