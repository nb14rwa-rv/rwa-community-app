import { Link } from 'react-router-dom'
import { signInWithGoogle } from '../lib/supabase'
import { Icon } from '../components/Icon'

export default function SignIn() {
  return (
    <section className="glass-hero signin">
      <img className="signin-logo" src="/brand/rwa-logo-192.png" width={112} height={112} alt="NB 14th Block RWA logo" />
      <h1>NB 14th Block RWA</h1>
      <p>
        The community app for the Nagarabhavi 2nd Stage, 14th Block Residents' Welfare Association. Residents use it
        to see notices, their household and their fee status.
      </p>
      <p>Sign in to continue. We use Google only to confirm who you are.</p>
      <button className="btn-icon press" onClick={() => signInWithGoogle()}><Icon name="log-in" size={20} />Sign in with Google</button>
      <p className="muted">No Google account? Ask the committee to set one up for you.</p>
      <p className="muted"><Link to="/privacy">Privacy policy</Link></p>
    </section>
  )
}
