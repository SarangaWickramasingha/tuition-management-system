import { useEffect, useId, useRef } from 'react'

const stack = []
const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

function focusableInside(container) {
  if (!container) return []
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
    element => !element.hasAttribute('hidden') && element.getAttribute('aria-hidden') !== 'true',
  )
}

function resolveFallback(fallback) {
  if (!fallback) return null
  if (typeof fallback === 'function') return fallback()
  if (typeof fallback === 'object' && 'current' in fallback) return fallback.current
  return fallback
}

export function isTopDialog(panel) {
  return stack.at(-1)?.panel === panel
}

export function registerDialog(panel, fallback) {
  const opener = document.activeElement
  const rootOpener = stack.length ? stack[0].rootOpener : opener
  const entry = { panel, opener, rootOpener, fallback }
  stack.push(entry)

  if (panel && !panel.contains(document.activeElement)) {
    const targets = focusableInside(panel)
    const autoFocused = targets.find(el => el.hasAttribute('autofocus'))
    const firstControl = targets.find(el => !el.classList.contains('close-button'))
    ;(autoFocused || firstControl || targets[0] || panel).focus?.()
  }

  return () => {
    const index = stack.lastIndexOf(entry)
    const wasTop = index >= 0 && index === stack.length - 1
    if (index >= 0) stack.splice(index, 1)
    if (wasTop) {
      const target = opener?.isConnected
        ? opener
        : !stack.length && rootOpener?.isConnected
          ? rootOpener
          : resolveFallback(fallback)
      if (target && typeof target.focus === 'function' && target.isConnected) {
        target.focus()
      }
    }
  }
}

export function Dialog({
  title,
  onClose,
  children,
  wide = false,
  busy = false,
  fallbackFocus,
  ariaLabel,
}) {
  const headingId = useId()
  const dialogRef = useRef(null)
  const onCloseRef = useRef(onClose)
  const busyRef = useRef(busy)
  const fallbackRef = useRef(fallbackFocus)
  onCloseRef.current = onClose
  busyRef.current = busy
  fallbackRef.current = fallbackFocus

  useEffect(() => {
    const panel = dialogRef.current
    if (!panel) return undefined

    const unregister = registerDialog(panel, () => resolveFallback(fallbackRef.current))

    function handleKeyDown(event) {
      if (!isTopDialog(panel)) return
      if (event.key === 'Escape') {
        if (!busyRef.current) {
          event.preventDefault()
          onCloseRef.current?.()
        }
        return
      }
      if (event.key === 'Tab') {
        const targets = focusableInside(panel)
        if (!targets.length) {
          event.preventDefault()
          panel.focus?.()
          return
        }
        const first = targets[0]
        const last = targets[targets.length - 1]
        if (event.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) {
          event.preventDefault()
          first.focus()
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      unregister()
    }
  }, [])

  return (
    <div
      className="modal-backdrop"
      onMouseDown={event => {
        if (event.target === event.currentTarget && !busy) onClose?.()
      }}
    >
      <section
        ref={dialogRef}
        tabIndex={-1}
        className={`modal ${wide ? 'modal-wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={ariaLabel ? undefined : headingId}
        aria-label={ariaLabel || title}
      >
        <div className="modal-title">
          <h2 id={headingId}>{title}</h2>
          <button
            type="button"
            className="close-button"
            style={{ minWidth: '44px', minHeight: '44px' }}
            disabled={busy}
            onClick={() => !busy && onClose?.()}
            aria-label="Close"
          >
            ×
          </button>
        </div>
        {children}
      </section>
    </div>
  )
}

export function ConfirmDialog({
  title = 'Please confirm',
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  busy = false,
  fallbackFocus,
  onConfirm,
  onCancel,
}) {
  return (
    <Dialog
      title={title}
      onClose={() => !busy && onCancel?.()}
      busy={busy}
      fallbackFocus={fallbackFocus}
    >
      <div className="confirm-content">
        <p>{message}</p>
        <div className="form-actions">
          <button type="button" className="secondary-button" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={danger ? 'danger-button' : 'primary-button'}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? 'Please wait…' : confirmLabel}
          </button>
        </div>
      </div>
    </Dialog>
  )
}

export default Dialog
