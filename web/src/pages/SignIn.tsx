import { signInWithGoogle } from '../lib/supabase'
import { supportWhatsAppUrl, SUPPORT_MESSAGE } from '../lib/invite'
import { Icon } from '../components/Icon'

export default function SignIn() {
  const support = supportWhatsAppUrl(import.meta.env.VITE_SUPPORT_WHATSAPP as string | undefined, SUPPORT_MESSAGE)
  return (
    <section className="glass-hero signin">
      <img className="signin-logo" src="/brand/rwa-logo-192.png" width={112} height={112} alt="NB 14th Block RWA logo" />
      <h1>NB 14th Block RWA</h1>
      <div className="signin-actions">
        <button className="btn-icon press" onClick={() => signInWithGoogle()}><Icon name="log-in" size={20} />Sign in with Google</button>
        {support && (
          <a className="btn-icon press secondary" href={support} target="_blank" rel="noopener noreferrer">
            <Icon name="message-circle" size={20} />Need an invite? Contact support
          </a>
        )}
      </div>
    </section>
  )
}
