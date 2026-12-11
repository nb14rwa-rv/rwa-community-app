import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { supabase } from './lib/supabase'
import { useMe } from './lib/session'
import SignIn from './pages/SignIn'
import ClaimHouse from './pages/ClaimHouse'
import Home from './pages/Home'
import Households from './pages/Households'
import HouseholdDetail from './pages/HouseholdDetail'
import Directory from './pages/Directory'
import Dashboard from './pages/Dashboard'
import Admin from './pages/Admin'
import Privacy from './pages/Privacy'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Public: must load without signing in (Google's OAuth review needs to reach it). */}
        <Route path="/privacy" element={<main><Privacy /></main>} />
        <Route path="*" element={<Signed />} />
      </Routes>
    </BrowserRouter>
  )
}

function Signed() {
  const me = useMe()
  const wide = useLocation().pathname === '/'
  if (me.loading) return <main><p className="muted">Loading…</p></main>
  if (!me.session) return <main><SignIn /></main>

  const verified = me.houses.length > 0
  return (
    <>
      <header>
        <strong>NB 14th Block RWA</strong>
        <nav>
          {(verified || me.isAdmin) && <NavLink to="/" end>Households</NavLink>}
          {verified && <NavLink to="/me">My household</NavLink>}
          {(verified || me.isAdmin) && <NavLink to="/directory">Directory</NavLink>}
          {me.isAdmin && <NavLink to="/dashboard">Dashboard</NavLink>}
          {me.isAdmin && <NavLink to="/admin">Admin</NavLink>}
          <NavLink to="/privacy">Privacy</NavLink>
          <button className="link" onClick={() => supabase.auth.signOut()}>Sign out</button>
        </nav>
      </header>
      <main className={wide ? 'wide' : undefined}>
        <Routes>
          <Route path="/" element={verified || me.isAdmin ? <Households /> : <ClaimHouse me={me} />} />
          <Route path="/door" element={verified || me.isAdmin ? <HouseholdDetail /> : <Navigate to="/" />} />
          <Route path="/me" element={verified ? <Home me={me} /> : <Navigate to="/" />} />
          <Route path="/directory" element={verified || me.isAdmin ? <Directory isAdmin={me.isAdmin} /> : <Navigate to="/" />} />
          <Route path="/dashboard" element={me.isAdmin ? <Dashboard /> : <Navigate to="/" />} />
          <Route path="/admin" element={me.isAdmin ? <Admin /> : <Navigate to="/" />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>
    </>
  )
}
