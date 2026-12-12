import { signInWithGoogle } from '../lib/supabase'
import { Icon } from '../components/Icon'
import RequestInvite from '../components/RequestInvite'

export default function SignIn() {
  return (
    <section className="glass-hero signin">
      <img className="signin-logo" src="/brand/rwa-logo-192.png" width={112} height={112} alt="NB 14th Block RWA logo" />
      <h1>NB 14th Block RWA</h1>
      <div className="signin-actions">
        <button className="btn-icon press" onClick={() => signInWithGoogle()}><Icon name="log-in" size={20} />Sign in with Google</button>
        <RequestInvite />
      </div>
    </section>
  )
}
