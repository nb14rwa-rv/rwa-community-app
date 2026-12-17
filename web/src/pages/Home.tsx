import { useEffect, useState } from 'react'
import { supabase, linkGoogle } from '../lib/supabase'
import type { Me } from '../lib/session'
import { Icon } from '../components/Icon'
import StateMessage from '../components/StateMessage'
import HouseholdDetail from './HouseholdDetail'

type Notice = { id: string; title: string; body: string; pinned: boolean; created_at: string }

export default function Home({ me }: { me: Me }) {
  const [notices, setNotices] = useState<Notice[]>([])
  const [linkError, setLinkError] = useState<string | null>(null)

  useEffect(() => {
    supabase.from('notices').select('id,title,body,pinned,created_at')
      .order('pinned', { ascending: false }).order('created_at', { ascending: false }).limit(20)
      .then(({ data }) => setNotices(data ?? []))
  }, [me.houses])

  return (
    <>
      <HouseholdDetail doors={me.houses} />

      <section className="card surface">
        <h2>Notices</h2>
        {notices.length === 0 && <StateMessage kind="empty" message="No notices yet." />}
        {notices.map((n) => (
          <article key={n.id} className={n.pinned ? 'notice pinned' : 'notice'}>
            <h3>{n.pinned && <><Icon name="pin" size={18} /><span className="visually-hidden">Pinned: </span></>}{n.title}</h3>
            <p>{n.body}</p>
            <small className="muted">{new Date(n.created_at).toLocaleDateString('en-IN')}</small>
          </article>
        ))}
      </section>

      {me.session?.user.is_anonymous && (
        <section className="card surface">
          <h2>Add Google to this account</h2>
          <p className="muted">You are signed in on this phone only. If you clear this browser's data, you will need a new invite link. Adding Google lets you sign in from anywhere.</p>
          <button className="btn-icon press" onClick={() => { setLinkError(null); linkGoogle().catch((e: Error) => setLinkError(e.message)) }}>
            <Icon name="log-in" size={20} />Add Google
          </button>
          {linkError && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{linkError}</span></p>}
        </section>
      )}
    </>
  )
}
