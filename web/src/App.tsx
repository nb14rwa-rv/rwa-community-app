import { useEffect, useState } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from './lib/supabase'
import { stashAdminTarget, takeAdminTarget } from './lib/adminLink'
import { useMe } from './lib/session'
import { badgeText, isActive, navItems, withBadge } from './lib/nav'
import { usePendingClaimCount } from './lib/pendingClaims'
import './components/claimsalert.css'
import { canOpenDoor } from './lib/doorAccess'
import type { Me } from './lib/session'
import { showInviteFailedBanner } from './lib/joinFlow'
import { Icon } from './components/Icon'
import TabBar from './components/TabBar'
import SignIn from './pages/SignIn'
import NeedsInvite from './pages/NeedsInvite'
import Home from './pages/Home'
import RwaPage from './pages/RwaPage'
import HouseholdDetail from './pages/HouseholdDetail'
import Directory from './pages/Directory'
import RemindersPage from './pages/RemindersPage'
import Dashboard from './pages/Dashboard'
import Admin from './pages/Admin'
import Privacy from './pages/Privacy'
import Join from './pages/Join'
import Install from './pages/Install'
import InstallBanner from './components/InstallBanner'
import WhatsAppFab from './components/WhatsAppFab'
import QuickPaymentFab from './components/QuickPaymentFab'
import ComplaintFab from './components/ComplaintFab'
import { useInstall } from './lib/useInstall'

function Footer() {
  const { standalone } = useInstall()
  return (
    <footer className="site-footer">
      <Link to="/privacy"><Icon name="lock" size={14} /> Privacy</Link>
      {!standalone && <> · <Link to="/install">Install the app</Link></>}
      <div className="app-version muted">Version {__APP_VERSION__} · Developed by Avadhuta Technologies</div>
    </footer>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Public: must load without signing in (Google's OAuth review needs to reach it). */}
        <Route path="/privacy" element={<main><Privacy /></main>} />
        <Route path="/join" element={<main><Join /></main>} />
        <Route path="/install" element={<main><Install /></main>} />
        <Route path="*" element={<Signed />} />
      </Routes>
      <WhatsAppFab />
      <ComplaintFab />
    </BrowserRouter>
  )
}

// An invite carried by an account that already has a house is not used; say so wherever the user lands.
function InviteNotUsedBanner({ onDismiss }: { onDismiss: () => void }) {
  return (
    <div className="card surface invite-banner" role="status">
      <p>This account is already linked to someone, so the invite was not used. Ask the committee for help.</p>
      <button className="link press" onClick={onDismiss} aria-label="Dismiss this message">
        <Icon name="x" size={16} /> Dismiss
      </button>
    </div>
  )
}

// A resident may open only their own doors; anything else (an old bookmark, a typed URL) goes home.
function DoorRoute({ me }: { me: Me }) {
  const [params] = useSearchParams()
  const no = params.get('no')?.trim() ?? ''
  return canOpenDoor(me, no) ? <HouseholdDetail isAdmin={me.isAdmin} /> : <Navigate to="/" replace />
}

function Signed() {
  const me = useMe()
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const signedIn = !me.loading && !!me.session
  // An admin link (/admin?invite=...) survives the Google sign-in redirect, which lands on the site root.
  useEffect(() => {
    if (me.loading) return
    if (!signedIn) { stashAdminTarget(pathname, search); return }
    const target = takeAdminTarget()
    if (target && pathname === '/') navigate(target, { replace: true })
  }, [me.loading, signedIn, pathname, search, navigate])
  const [bannerDismissed, setBannerDismissed] = useState(false)
  const pendingClaims = usePendingClaimCount(!!me.session && me.isAdmin, pathname)
  if (me.loading) return <main><p className="muted">Loading…</p></main>
  if (!me.session) return <><main><SignIn /></main><Footer /></>

  const verified = me.houses.length > 0
  const items = withBadge(navItems({ verified, isAdmin: me.isAdmin }), '/admin', pendingClaims)
  return (
    <>
      <header>
        <strong className="brand">
          <img src="/brand/rwa-logo-96.png" alt="" width="32" height="32" />
          NB 14th Block RWA
        </strong>
        {items.length > 0 && (
          <nav aria-label="Primary" className="top-nav">
            {items.map((item) => (
              <Link key={item.to} to={item.to}
                className={isActive(item, pathname) ? 'active' : undefined}
                aria-current={isActive(item, pathname) ? 'page' : undefined}>
                <Icon name={item.icon} size={16} /> {item.label}
                {badgeText(item.badge ?? 0) && <b className="nav-badge" aria-label={`${item.badge} waiting`}>{badgeText(item.badge ?? 0)}</b>}
              </Link>
            ))}
          </nav>
        )}
        <button className="link signout" onClick={() => supabase.auth.signOut()}>
          <Icon name="log-out" size={16} /> Sign out
        </button>
      </header>
      <main key={pathname} className="page-fade">
        {!bannerDismissed && showInviteFailedBanner(me) && (
          <InviteNotUsedBanner onDismiss={() => setBannerDismissed(true)} />
        )}
        <Routes>
          <Route path="/" element={me.isAdmin ? <Navigate to="/dashboard" replace /> : verified ? <Home me={me} /> : <NeedsInvite me={me} />} />
          <Route path="/home" element={me.isAdmin && verified ? <Home me={me} /> : <Navigate to="/" replace />} />
          <Route path="/households" element={<Navigate to="/directory?tab=people" replace />} />
          <Route path="/door" element={verified || me.isAdmin ? <DoorRoute me={me} /> : <Navigate to="/" replace />} />
          <Route path="/me" element={<Navigate to="/" replace />} />
          <Route path="/rwa" element={verified || me.isAdmin ? <RwaPage isAdmin={me.isAdmin} /> : <Navigate to="/" />} />
          <Route path="/directory" element={verified || me.isAdmin ? <Directory isAdmin={me.isAdmin} houses={me.houses} /> : <Navigate to="/" />} />
          <Route path="/dashboard" element={me.isAdmin ? <Dashboard verified={verified} /> : <Navigate to="/" />} />
          <Route path="/reminders" element={me.isAdmin ? <RemindersPage /> : <Navigate to="/" />} />
          <Route path="/admin" element={me.isAdmin ? <Admin isSuper={me.isSuper} /> : <Navigate to="/" />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
        <InstallBanner />
      </main>
      <Footer />
      {me.isAdmin && <QuickPaymentFab />}
      <TabBar items={items} />
    </>
  )
}
