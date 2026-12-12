import { useEffect, useState } from 'react'
import { supabase, linkGoogle } from '../lib/supabase'
import type { Me } from '../lib/session'
import { Icon } from '../components/Icon'
import StateMessage from '../components/StateMessage'

type Person = { id: string; house_no: string; full_name: string; age: number | null; gender: string | null; relative_type: string | null; relative_name: string | null; confirmed: boolean; user_id: string | null }
type Fee = { house_no: string; full_name: string; fee_type: string; year: number; paid: boolean }
type Notice = { id: string; title: string; body: string; pinned: boolean; created_at: string }

export default function Home({ me }: { me: Me }) {
  const [people, setPeople] = useState<Person[]>([])
  const [fees, setFees] = useState<Fee[]>([])
  const [notices, setNotices] = useState<Notice[]>([])
  const [linkError, setLinkError] = useState<string | null>(null)

  useEffect(() => {
    supabase.from('people').select('id,house_no,full_name,age,gender,relative_type,relative_name,confirmed,user_id')
      .in('house_no', me.houses).order('full_name').then(({ data }) => setPeople(data ?? []))
    supabase.rpc('my_fee_status').then(({ data }) => setFees((data as Fee[]) ?? []))
    supabase.from('notices').select('id,title,body,pinned,created_at')
      .order('pinned', { ascending: false }).order('created_at', { ascending: false }).limit(20)
      .then(({ data }) => setNotices(data ?? []))
  }, [me.houses])

  return (
    <>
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

      <section className="card surface">
        <h2>My household ({me.houses.join(', ')})</h2>
        <p className="muted">Only your household and the committee can see ages and relatives.</p>
        <ul className="plain">
          {people.map((p) => (
            <li key={p.id}>
              <strong>{p.full_name}</strong>
              {p.age != null && <> · {p.age}{p.gender ? ` ${p.gender}` : ''}</>}
              {p.relative_name && <> · {p.relative_type} {p.relative_name}</>}
              {!p.confirmed && <span className="tag">from old records, unconfirmed</span>}
            </li>
          ))}
        </ul>
      </section>

      <section className="card surface">
        <h2>Fees</h2>
        {fees.length === 0 && <p className="muted">No fees recorded yet.</p>}
        <ul className="plain">
          {fees.map((f) => (
            <li key={`${f.full_name}-${f.fee_type}-${f.year}`}>
              {f.year} {f.fee_type} · {f.full_name} · <span className={f.paid ? 'paid' : 'unpaid'}><Icon name={f.paid ? 'circle-check' : 'clock'} size={16} />{f.paid ? 'Paid' : 'To Pay'}</span>
            </li>
          ))}
        </ul>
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
