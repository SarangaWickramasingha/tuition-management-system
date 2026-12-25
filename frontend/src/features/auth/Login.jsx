import { useState } from 'react'
import { api } from '../../api'
import { Field } from '../../components/Common'

function signInError(error) {
  if (error.status === 401) return { message: 'Incorrect username or password.', invalid: true }
  if (!error.status) return { message: 'Cannot reach the server. Check your connection and try again.' }
  if (error.status === 429) return { message: error.retryAfter ? error.message : error.payload?.detail || 'Too many attempts. Please try again later.' }
  if (error.status === 403) return { message: error.payload?.detail || 'Could not verify this sign-in. Please try again.' }
  return { message: 'Sign-in is unavailable right now. Please try again.' }
}

export default function Login({ onLogin }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    if (!username.trim() || !password) {
      setError({ message: 'Enter both your username and password.', invalid: true })
      return
    }
    setBusy(true)
    setError(null)
    try {
      onLogin(await api.login(username, password))
    } catch (loginError) {
      setError(signInError(loginError))
    } finally {
      setBusy(false)
    }
  }

  return <main className="login-page"><form className="login-card" onSubmit={submit}>
    <span className="login-kicker">TUITION REGISTER</span><h1>Welcome back</h1><p>Sign in to manage your classes and records.</p>
    <Field label="Username"><input autoComplete="username" value={username} onChange={event => setUsername(event.target.value)} required aria-invalid={Boolean(error?.invalid)} /></Field>
    <Field label="Password"><input autoComplete="current-password" type="password" value={password} onChange={event => setPassword(event.target.value)} required aria-invalid={Boolean(error?.invalid)} /></Field>
    {error && <p role="alert" className="form-error">{error.message}</p>}
    <button className="primary-button login-submit" disabled={busy}>{busy ? 'Signing in...' : 'Sign in'}</button>
  </form></main>
}
