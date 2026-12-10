import { Link } from 'react-router-dom'
import { signInWithGoogle } from '../lib/supabase'

export default function SignIn() {
  return (
    <section className="card">
      <h1>NB 14th Block RWA</h1>
      <p>
        The community app for the Nagarabhavi 2nd Stage, 14th Block Residents' Welfare Association. Residents use it
        to see notices, their household and their fee status.
      </p>
      <p>Sign in to continue. We use Google only to confirm who you are.</p>
      <button onClick={() => signInWithGoogle()}>Sign in with Google</button>
      <p className="muted">No Google account? Ask the committee to set one up for you.</p>
      <p className="muted"><Link to="/privacy">Privacy policy</Link></p>
    </section>
  )
}
