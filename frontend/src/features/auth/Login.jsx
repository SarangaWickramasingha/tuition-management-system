import { useState } from 'react'
import { api } from '../../api'
import { Field } from '../../components/Common'

export default function Login({ onLogin }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event) {
    event.preventDefault()
    if (!username.trim() || !password) {
      setError('Enter both your username and password.')
      return
    }
    setBusy(true)
    setError('')
    try { onLogin(await api.login(username, password)) } catch (loginError) { setError(loginError.message) } finally { setBusy(false) }
  }

  return <main className="login-page"><form className="login-card" onSubmit={submit}>
    <span className="login-kicker">TUITION REGISTER</span><h1>Welcome back</h1><p>Sign in to manage your classes and records.</p>
    <Field label="Username"><input autoComplete="username" value={username} onChange={event => setUsername(event.target.value)} required aria-invalid={Boolean(error)} /></Field>
    <Field label="Password"><input autoComplete="current-password" type="password" value={password} onChange={event => setPassword(event.target.value)} required aria-invalid={Boolean(error)} /></Field>
    {error && <p className="form-error">{error}</p>}
    <button className="primary-button login-submit" disabled={busy}>{busy ? 'Signing in...' : 'Sign in'}</button>
  </form></main>
}
