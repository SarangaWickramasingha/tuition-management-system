import { useEffect, useRef } from 'react'

// The same links form the desktop navigation and the mobile drawer. AppLayout
// owns dismissal (including Escape) and returns focus to the menu button.
export default function MobileMenu({ open, onClose, children }) {
  const panel = useRef(null)
  const closeButton = useRef(null)

  useEffect(() => {
    if (open) closeButton.current.focus()
  }, [open])

  useEffect(() => {
    if (!open) return
    const desktop = window.matchMedia?.('(min-width: 768px)')
    if (!desktop) return
    function onResize(event) {
      if (!event.matches) return
      const current = panel.current.querySelector('[aria-current="page"]') || panel.current.querySelector('a[href]')
      onClose()
      current?.focus()
    }
    desktop.addEventListener('change', onResize)
    return () => desktop.removeEventListener('change', onResize)
  }, [open, onClose])

  function wrapTab(event) {
    if (event.key !== 'Tab') return
    const links = panel.current.querySelectorAll('a[href]')
    const first = closeButton.current
    const last = links[links.length - 1] || first
    if (event.target !== (event.shiftKey ? first : last)) return
    event.preventDefault()
    const next = event.shiftKey ? last : first
    next.focus()
  }

  return <nav
    ref={panel}
    id="main-navigation"
    className={open ? 'is-open' : ''}
    aria-label="Main navigation"
    onKeyDown={open ? wrapTab : undefined}
  >
    <button ref={closeButton} className="drawer-close" type="button" aria-label="Close navigation menu" onClick={onClose}>×</button>
    {children}
  </nav>
}
