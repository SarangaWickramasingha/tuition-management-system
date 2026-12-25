import { useEffect, useId, useRef } from 'react'

const openDialogStack = []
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

export function Dialog({ title, onClose, children, wide = false, busy = false, ariaLabel }) {
  const headingId = useId()
  const dialogRef = useRef(null)
  const onCloseRef = useRef(onClose)
  const busyRef = useRef(busy)
  onCloseRef.current = onClose
  busyRef.current = busy

  useEffect(() => {
    const dialogId = Symbol('dialog')
    const opener = document.activeElement
    openDialogStack.push(dialogId)

    const container = dialogRef.current
    if (container && !container.contains(document.activeElement)) {
      const targets = focusableInside(container)
      const firstInput = targets.find(el => !el.classList.contains('close-button'))
      ;(firstInput || targets[0] || container).focus?.()
    }

    function handleKeyDown(event) {
      if (openDialogStack[openDialogStack.length - 1] !== dialogId) return
      if (event.key === 'Escape') {
        if (!busyRef.current) {
          event.preventDefault()
          onCloseRef.current?.()
        }
        return
      }
      if (event.key === 'Tab' && container) {
        const targets = focusableInside(container)
        if (!targets.length) {
          event.preventDefault()
          container.focus?.()
          return
        }
        const first = targets[0]
        const last = targets[targets.length - 1]
        if (event.shiftKey && (document.activeElement === first || !container.contains(document.activeElement))) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && (document.activeElement === last || !container.contains(document.activeElement))) {
          event.preventDefault()
          first.focus()
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      const index = openDialogStack.lastIndexOf(dialogId)
      if (index !== -1) openDialogStack.splice(index, 1)
      if (opener && typeof opener.focus === 'function' && opener.isConnected) {
        opener.focus()
      }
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
  onConfirm,
  onCancel,
}) {
  return (
    <Dialog title={title} onClose={() => !busy && onCancel?.()} busy={busy}>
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
