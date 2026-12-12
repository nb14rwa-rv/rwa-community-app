import { supabase } from '../lib/supabase'
import type { Me } from '../lib/session'
import { supportWhatsAppUrl } from '../lib/invite'
import { Icon } from '../components/Icon'

export default function NeedsInvite({ me }: { me: Me }) {
  const support = supportWhatsAppUrl(
    import.meta.env.VITE_SUPPORT_WHATSAPP as string | undefined,
    'Hi, I need my invite link for the NB 14th Block RWA app. House number: ',
  )
  return (
    <section className="card surface">
      <h2>Your invite</h2>
      {me.inviteFailed && (
        <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>That invite link is no longer valid. Ask the committee for a new one.</span></p>
      )}
      <p>Ask the committee for your personal invite link. They can send it on WhatsApp or show you a QR code.</p>
      <div className="row">
        {support && (
          <a className="btn-icon press" href={support} target="_blank" rel="noopener noreferrer">
            <Icon name="external-link" size={18} />Message the committee on WhatsApp
          </a>
        )}
        <button className="secondary press" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </div>
    </section>
  )
}
