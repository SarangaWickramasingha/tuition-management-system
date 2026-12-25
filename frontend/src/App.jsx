import { useEffect, useState } from 'react'
import { Link, Navigate, Route, Routes, matchPath, useLocation, useNavigate } from 'react-router-dom'
import { api, freshGet } from './api'
import { ErrorNotice, PageHeading } from './components/Common'
import Dashboard from './features/dashboard/Dashboard'
import Teachers from './features/teachers/Teachers'
import Classes from './features/classes/Classes'
import Students from './features/students/Students'
import Fees from './features/fees/Fees'
import Login from './features/auth/Login'
import { allowedPath, can } from './features/auth/session'
import Settings from './features/settings/Settings'
import { useLoad } from './hooks/useLoad'
import Schedule from './features/dashboard/Schedule'
import AppLayout from './layout/AppLayout'

// Never reuse the office directory cache for a personal schedule.
async function loadMyClasses() {
  try {
    return await freshGet('/classes/')
  } catch (error) {
    if (error.status === 403) return null
    throw error
  }
}

function MyClasses() {
  const { data, busy, error, run } = useLoad(loadMyClasses)
  if (!busy && !error && data === null) {
    return <PageHeading title="My classes" description="Your teacher profile is linked. Class access isn’t enabled for this account yet." />
  }
  return <>
    <PageHeading title="My classes" description="Your weekly teaching schedule." />
    {error
      ? <ErrorNotice error="Your class schedule is unavailable." onRetry={run} />
      : <Schedule classes={data ?? []} busy={busy} />}
  </>
}

function RouteFallback({ pages, home }) {
  const { pathname } = useLocation()
  const requested = pages.find(page => matchPath(page.path, pathname))
  if (!requested || requested.path === '/') return <Navigate to={home.path} replace />

  const message = requested.path === '/settings'
    ? 'Settings requires administrator access.'
    : 'Your account does not have access to this page.'
  return <PageHeading title="Access restricted" description={<span role="alert">{message}</span>}>
    <Link className="primary-button" to={home.path}>Return to {home.label.toLowerCase()}</Link>
  </PageHeading>
}

export default function App() {
  const [toast, setToast] = useState('')
  const [account, setAccount] = useState({ loading: true, user: null })
  const [logoutState, setLogoutState] = useState('idle')
  const navigate = useNavigate()

  useEffect(() => {
    function updateSession({ detail: user }) {
      setAccount({ loading: false, user })
      setToast('')
      setLogoutState('idle')
    }
    window.addEventListener('api-session', updateSession)
    return () => window.removeEventListener('api-session', updateSession)
  }, [])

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
  // Directory mutations invalidate the cache. The page's own run() shares this request.
  const reload = loader => () => loader().catch(error => notify(error.message))

  async function signOut() {
    if (logoutState === 'pending') return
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
  if (!account.user) return <Login onLogin={user => {
    setLogoutState('idle')
    setAccount({ loading: false, user })
  }} />

  const user = account.user
  const office = can(user, 'office')
  const signingOut = logoutState === 'pending'
  const logoutError = logoutState === 'failed' && <ErrorNotice error="Couldn’t confirm sign-out." onRetry={signOut} />
  const updateUsername = username => setAccount(current => current.user?.id === user.id ? {
    ...current, user: { ...current.user, username },
  } : current)

  const pages = [
    { path: '/', label: 'Dashboard', element: <Dashboard notify={notify} /> },
    { path: '/teachers', label: 'Teachers', element: <Teachers notify={notify} reload={reload(api.teachers)} /> },
    {
      path: '/classes', label: office ? 'Classes' : 'My classes',
      element: office ? <Classes account={user} notify={notify} reload={reload(api.classes)} /> : <MyClasses />,
    },
    { path: '/students', label: 'Students', element: <Students notify={notify} reload={reload(api.students)} /> },
    {
      path: '/fees', label: office ? 'Fee tracker' : 'My payments',
      // Until the teacher panel is connected, Fees always loads the student register.
      element: office
        ? <Fees account={user} notify={notify} />
        : <PageHeading title="My payments" description="Personal payout reports are not available yet." />,
    },
    {
      path: '/settings', label: 'Settings',
      element: <Settings account={user} onAccountChange={updateUsername} />,
    },
  ]
  const routes = pages.filter(page => allowedPath(user, page.path))

  if (!routes.length) return <main className="login-page">
    <section className="login-card">
      <h1>No access assigned</h1>
      <p>Signed in as {user.username}.</p>
      <p>Ask your administrator to check your account access.</p>
      {logoutError}
      <button className="primary-button login-submit" disabled={signingOut} onClick={signOut}>
        {signingOut ? 'Signing out...' : 'Sign out'}
      </button>
    </section>
  </main>

  // Remount open forms and loaded records if the session or its access changes.
  const accessKey = JSON.stringify([user.id, user.teacher_id, user.permissions])
  return <AppLayout key={accessKey} account={user} routes={routes} onSignOut={signOut} signingOut={signingOut}>
    {logoutError}
    <Routes>
      {routes.map(({ path, element }) => <Route key={path} path={path} element={element} />)}
      <Route path="*" element={<RouteFallback pages={pages} home={routes[0]} />} />
    </Routes>
    {toast && <div className="toast" role="status">{toast}</div>}
  </AppLayout>
}
