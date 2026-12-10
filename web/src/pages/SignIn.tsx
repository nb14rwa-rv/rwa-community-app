import { signInWithGoogle } from '../lib/supabase'

export default function SignIn() {
  return (
    <section className="card">
      <h1>NB 14th Block RWA</h1>
      <p>Sign in to see notices, your household and your fee status.</p>
      <button onClick={() => signInWithGoogle()}>Sign in with Google</button>
      <p className="muted">No Google account? Ask the committee to set one up for you.</p>
    </section>
  )
}
