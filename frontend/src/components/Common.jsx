import { useEffect } from 'react'

export function PageHeading({ title, description, action, onAction, children }) {
  return <>
    <div className="page-heading">
      <div><h1>{title}</h1><p>{description}</p></div>
      {action && <button className="primary-button" onClick={onAction}>{action}</button>}
    </div>
    {children}
  </>
}

export function SectionTitle({ title, count }) {
  return <div className="section-title"><h2>{title}</h2>{count !== undefined && <span>{count} {count === 1 ? 'record' : 'records'}</span>}</div>
}

export function ErrorNotice({ error, onRetry }) {
  return error ? <div className="error-notice" role="alert">{error} <button type="button" onClick={onRetry}>Retry</button></div> : null
}

export function EmptyState({ children = 'No records yet.' }) {
  return <div className="empty-state">{children}</div>
}

export function Table({ headers, children }) {
  return <div className="table-scroll"><table><thead><tr>{headers.map(header => <th key={header}>{header}</th>)}</tr></thead><tbody>{children}</tbody></table></div>
}

export function ActionLink({ children, onClick }) {
  return <button className="text-action" onClick={onClick}>{children}</button>
}

export function Field({ label, children, className = '' }) {
  return <label className={`field ${className}`}><span>{label}</span>{children}</label>
}

export function StatusBadge({ status }) {
  return <span className={`badge ${status === 'Paid' ? 'paid' : 'unpaid'}`}>{status}</span>
}

export function Modal({ title, onClose, children, wide = false }) {
  useEffect(() => {
    const handleKeyDown = event => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  return <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <section className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
      <div className="modal-title"><h2>{title}</h2><button className="close-button" onClick={onClose} aria-label="Close">×</button></div>
      {children}
    </section>
  </div>
}

export function ConfirmModal({ title = 'Please confirm', message, confirmLabel = 'Confirm', danger = false, busy = false, onConfirm, onCancel }) {
  return <Modal title={title} onClose={() => !busy && onCancel()}>
    <div className="confirm-content"><p>{message}</p><div className="form-actions">
      <button type="button" className="secondary-button" onClick={onCancel} disabled={busy}>Cancel</button>
      <button type="button" className={danger ? 'danger-button' : 'primary-button'} onClick={onConfirm} disabled={busy}>{busy ? 'Please wait…' : confirmLabel}</button>
    </div></div>
  </Modal>
}
