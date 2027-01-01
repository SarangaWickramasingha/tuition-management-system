import { NavLink } from 'react-router-dom'
import MobileMenu from './MobileMenu'

export default function Navigation({ routes, open, onClose }) {
  return <MobileMenu open={open} onClose={onClose}>
    {routes.map(({ path, label }) => <NavLink
      key={path}
      to={path}
      end
      className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}
      onClick={onClose}
    >{label}</NavLink>)}
  </MobileMenu>
}
