import { Link } from 'react-router-dom'
import InstallHelp from '../components/InstallHelp'
import { Icon } from '../components/Icon'

/** Public page you can send on WhatsApp: opens with the right steps for whoever's phone it lands on. */
export default function Install() {
  return (
    <>
      <section className="glass-hero signin install-page">
        <img className="signin-logo" src="/brand/rwa-logo-192.png" width={96} height={96} alt="NB 14th Block RWA logo" />
        <h1>NB 14th Block RWA</h1>
        <p className="muted">Keep the app on your home screen so it opens in one tap, like any other app.</p>
        <InstallHelp />
        <p><Link to="/">Go to the app</Link></p>
      </section>
      <footer className="site-footer"><Link to="/privacy"><Icon name="lock" size={14} /> Privacy</Link></footer>
    </>
  )
}
