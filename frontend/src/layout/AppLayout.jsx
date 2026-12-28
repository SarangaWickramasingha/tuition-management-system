import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import Navigation from './Navigation'

export default function AppLayout({ account, routes, onSignOut, signingOut, children }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuButton = useRef(null)
  function closeMenu() {
    if (menuOpen) menuButton.current?.focus()
    setMenuOpen(false)
  }

  return <div className="app-shell" onKeyDown={event => {
    if (event.key === 'Escape') closeMenu()
  }}>
    <header className="topbar">
      {menuOpen && <button className="drawer-backdrop" tabIndex={-1} aria-hidden="true" onClick={closeMenu} />}
      <Link to={routes[0].path} className="brand" onClick={closeMenu}>Tuition Register</Link>
      <Navigation routes={routes} open={menuOpen} onClose={closeMenu} />
      <div className="account-tools">
        <span className="group-label">{account.username}</span>
        <button className="logout-button" disabled={signingOut} onClick={() => { closeMenu(); onSignOut() }}>
          {signingOut ? 'Signing out...' : 'Sign out'}
        </button>
      </div>
      <button
        ref={menuButton}
        className="hamburger-button"
        type="button"
        aria-label="Open navigation menu"
        aria-expanded={menuOpen}
        aria-controls="main-navigation"
        onClick={() => setMenuOpen(open => !open)}
      >☰</button>
    </header>
    <main className="page-wrap" inert={menuOpen ? '' : undefined}>{children}</main>
  </div>
}
