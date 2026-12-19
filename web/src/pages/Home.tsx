import { useState } from 'react'
import { linkGoogle } from '../lib/supabase'
import type { Me } from '../lib/session'
import { Icon } from '../components/Icon'
import HouseholdDetail from './HouseholdDetail'
import ClaimsAlert from '../components/ClaimsAlert'
import LatestPost from './LatestPost'
import PhonePrompt from './PhonePrompt'

export default function Home({ me }: { me: Me }) {
  const [linkError, setLinkError] = useState<string | null>(null)

  return (
    <>
      <ClaimsAlert isAdmin={me.isAdmin} />
      <PhonePrompt />
      <LatestPost />
      <HouseholdDetail doors={me.houses} />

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
