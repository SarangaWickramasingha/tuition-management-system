import { useEffect, useState } from 'react'
import { Link, NavLink, Route, Routes, useNavigate } from 'react-router-dom'
import { api } from './api'
import { ErrorNotice } from './components/Common'
import Dashboard from './features/dashboard/Dashboard'
import Teachers from './features/teachers/Teachers'
import Classes from './features/classes/Classes'
import Students from './features/students/Students'
import Fees from './features/fees/Fees'
import Login from './features/auth/Login'
import { can } from './features/auth/session'
import Settings from './features/settings/Settings'

const navigation = [['/', 'Dashboard'], ['/teachers', 'Teachers'], ['/classes', 'Classes'], ['/students', 'Students'], ['/fees', 'Fee tracker'], ['/settings', 'Settings']]

export default function App() {
  const [refresh, setRefresh] = useState(0)
  const [toast, setToast] = useState('')
  const [account, setAccount] = useState({ loading: true, user: null })
  const [logoutState, setLogoutState] = useState('idle')
  const [menuOpen, setMenuOpen] = useState(false)
  const navigate = useNavigate()

  useEffect(() => {
    if (!toast) return undefined
    const timer = setTimeout(() => setToast(''), 3500)
    return () => clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    if (!account.loading) return
    let active = true
    api.me().then(user => {
      if (active) setAccount({ loading: false, user })
    }).catch(error => {
      if (active) setAccount({ loading: false, user: null, failed: error.status !== 401 })
    })
    return () => { active = false }
  }, [account.loading])

  const notify = message => setToast(message)
  const reload = () => setRefresh(value => value + 1)
  const closeMenu = () => setMenuOpen(false)

  async function signOut() {
    if (logoutState === 'pending') return
    closeMenu()
    setLogoutState('pending')
    try {
      await api.logout()
    } catch {
      setLogoutState('failed')
      return
    }
    setLogoutState('idle')
    setToast('')
    setAccount({ loading: false, user: null })
    navigate('/', { replace: true })
  }

  if (account.loading) return <div className="auth-loading" role="status">Loading your account...</div>
  if (account.failed) return <main className="login-page">
    <section className="login-card">
      <h1>Couldn’t check your session</h1>
      <p role="alert">Check your connection and try again.</p>
      <button className="primary-button login-submit" onClick={() => setAccount({ loading: true, user: null })}>Retry</button>
    </section>
  </main>
  if (!account.user) return <Login onLogin={user => setAccount({ loading: false, user })} />

  const signingOut = logoutState === 'pending'
  const logoutError = logoutState === 'failed' && <ErrorNotice error="Couldn’t confirm sign-out." onRetry={signOut} />
  const signOutButton = <button className="logout-button" disabled={signingOut} onClick={signOut}>
    {signingOut ? 'Signing out...' : 'Sign out'}
  </button>
  const hasSettings = can(account.user, 'settings')

  // Keep office data loaders unmounted until teacher-scoped views are available.
  if (!can(account.user, 'office')) {
    const teacher = account.user.teacher_id != null && can(account.user, 'reports.own')
    return <main className="login-page">
      <section className="login-card">
        <h1>{teacher ? 'Teacher account' : 'No access assigned'}</h1>
        <p>Signed in as {account.user.username}.</p>
        <p>{teacher
          ? 'Your teacher profile is linked. Teacher views are not available yet.'
          : 'Ask your administrator to check your account access.'}</p>
        {logoutError}
        <button className="primary-button login-submit" disabled={signingOut} onClick={signOut}>
          {signingOut ? 'Signing out...' : 'Sign out'}
        </button>
      </section>
    </main>
  }

  return <div className="app-shell">
    {menuOpen && <button className="drawer-backdrop" aria-label="Close navigation menu" onClick={closeMenu} />}
    <header className="topbar">
      <Link to="/" className="brand">Tuition Register</Link>
      <nav id="main-navigation" className={menuOpen ? 'is-open' : ''} aria-label="Main navigation">
        <button className="drawer-close" type="button" aria-label="Close navigation menu" onClick={closeMenu}>×</button>
        {navigation.filter(([to]) => to !== '/settings' || hasSettings).map(([to, label]) => <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'} onClick={closeMenu}>{label}</NavLink>)}
      </nav>
      <div className="account-tools"><span className="group-label">{account.user.username}</span>{signOutButton}</div>
      <button className="hamburger-button" type="button" aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'} aria-expanded={menuOpen} aria-controls="main-navigation" onClick={() => setMenuOpen(open => !open)}>{menuOpen ? '×' : '☰'}</button>
    </header>
    <main className="page-wrap">{logoutError}<Routes>
      <Route path="/" element={<Dashboard notify={notify} />} />
      <Route path="/teachers" element={<Teachers key={refresh} notify={notify} reload={reload} />} />
      <Route path="/classes" element={<Classes key={refresh} notify={notify} reload={reload} />} />
      <Route path="/students" element={<Students key={refresh} notify={notify} reload={reload} />} />
      <Route path="/fees" element={<Fees notify={notify} />} />
      <Route path="/settings" element={hasSettings
        ? <Settings account={account.user} onAccountChange={username => setAccount(current => ({ ...current, user: { ...current.user, username } }))} />
        : <p>Settings requires administrator access. <Link to="/">Return to dashboard</Link></p>} />
      <Route path="*" element={<Dashboard notify={notify} />} />
    </Routes></main>
    {toast && <div className="toast" role="status">{toast}</div>}
  </div>
}
