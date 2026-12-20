import { supabase } from '../lib/supabase'
import type { Me } from '../lib/session'
import RequestInvite from '../components/RequestInvite'
import { Icon } from '../components/Icon'

export default function NeedsInvite({ me }: { me: Me }) {
  const googleName = (me.session?.user.user_metadata?.full_name as string | undefined) ?? ''
  return (
    <section className="card surface">
      <h2>Your invite</h2>
      {me.inviteFailed && (
        <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>That invite link is no longer valid. Ask the committee for a new one.</span></p>
      )}
      <p className="muted">Opened an invite link and ended up here? Open the link from your WhatsApp message again and tap "Yes, this is me".</p>
      <p>Ask the committee for your personal invite link. They can send it on WhatsApp or show you a QR code.</p>
      <RequestInvite defaultName={googleName} startOpen />
      <div className="stack-actions">
        <button className="secondary press" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </div>
    </section>
  )
}
