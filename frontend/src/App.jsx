import { useEffect, useState } from 'react'
import { Link, NavLink, Route, Routes, useNavigate } from 'react-router-dom'
import { api } from './api'
import Dashboard from './features/dashboard/Dashboard'
import Teachers from './features/teachers/Teachers'
import Classes from './features/classes/Classes'
import Students from './features/students/Students'
import Fees from './features/fees/Fees'
import Login from './features/auth/Login'
import Settings from './features/settings/Settings'

const navigation = [['/', 'Dashboard'], ['/teachers', 'Teachers'], ['/classes', 'Classes'], ['/students', 'Students'], ['/fees', 'Fee tracker'], ['/settings', 'Settings']]

export default function App() {
  const [refresh, setRefresh] = useState(0)
  const [toast, setToast] = useState('')
  const [account, setAccount] = useState({ loading: true, user: null })
  const [menuOpen, setMenuOpen] = useState(false)
  const navigate = useNavigate()

  useEffect(() => {
    if (!toast) return undefined
    const timer = setTimeout(() => setToast(''), 3500)
    return () => clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    api.me().then(user => setAccount({ loading: false, user })).catch(() => setAccount({ loading: false, user: null }))
  }, [])

  const notify = message => setToast(message)
  const reload = () => setRefresh(value => value + 1)
  const closeMenu = () => setMenuOpen(false)

  async function signOut() {
    try {
      await api.logout()
    } finally {
      setAccount({ loading: false, user: null })
      navigate('/')
    }
  }

  if (account.loading) return <div className="auth-loading">Loading your account...</div>
  if (!account.user) return <Login onLogin={user => setAccount({ loading: false, user })} />

  return <div className="app-shell">
    {menuOpen && <button className="drawer-backdrop" aria-label="Close navigation menu" onClick={closeMenu} />}
    <header className="topbar">
      <Link to="/" className="brand">Tuition Register</Link>
      <nav id="main-navigation" className={menuOpen ? 'is-open' : ''} aria-label="Main navigation">
        <button className="drawer-close" type="button" aria-label="Close navigation menu" onClick={closeMenu}>×</button>
        {navigation.map(([to, label]) => <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'} onClick={closeMenu}>{label}</NavLink>)}
      </nav>
      <div className="account-tools"><span className="group-label">{account.user.username}</span><button className="logout-button" onClick={signOut}>Sign out</button></div>
      <button className="hamburger-button" type="button" aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'} aria-expanded={menuOpen} aria-controls="main-navigation" onClick={() => setMenuOpen(open => !open)}>{menuOpen ? '×' : '☰'}</button>
    </header>
    <main className="page-wrap"><Routes>
      <Route path="/" element={<Dashboard notify={notify} />} />
      <Route path="/teachers" element={<Teachers key={refresh} notify={notify} reload={reload} />} />
      <Route path="/classes" element={<Classes key={refresh} notify={notify} reload={reload} />} />
      <Route path="/students" element={<Students key={refresh} notify={notify} reload={reload} />} />
      <Route path="/fees" element={<Fees notify={notify} />} />
      <Route path="/settings" element={<Settings onAccountChange={username => setAccount(current => ({ ...current, user: { ...current.user, username } }))} />} />
      <Route path="*" element={<Dashboard notify={notify} />} />
    </Routes></main>
    {toast && <div className="toast" role="status">{toast}</div>}
  </div>
}
