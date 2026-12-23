import { useEffect, useRef } from 'react'
import { NavLink } from 'react-router-dom'

export default function Navigation({ routes, open, onClose }) {
  const closeButton = useRef(null)
  useEffect(() => {
    if (open) closeButton.current?.focus()
  }, [open])

  return <nav id="main-navigation" className={open ? 'is-open' : ''} aria-label="Main navigation">
    <button ref={closeButton} className="drawer-close" type="button" aria-label="Close navigation menu" onClick={onClose}>×</button>
    {routes.map(({ path, label }) => <NavLink
      key={path}
      to={path}
      end
      className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}
      onClick={onClose}
    >{label}</NavLink>)}
  </nav>
}
