import { ConfirmDialog, Dialog } from './Dialog'

export function PageHeading({ title, description, action, onAction, children }) {
  return <>
    <div className="page-heading">
      <div><h1>{title}</h1><p>{description}</p></div>
      {action && <button className="primary-button" onClick={onAction}>{action}</button>}
    </div>
    {children}
  </>
}

export function SectionTitle({ title, count, headingRef }) {
  return (
    <div className="section-title">
      <h2 ref={headingRef} tabIndex={headingRef ? -1 : undefined}>{title}</h2>
      {count !== undefined && <span>{count} {count === 1 ? 'record' : 'records'}</span>}
    </div>
  )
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
  return <button type="button" className="text-action" onClick={onClick}>{children}</button>
}

export function Field({ label, children, className = '' }) {
  return <label className={`field ${className}`}><span>{label}</span>{children}</label>
}

export function StatusBadge({ status }) {
  return <span className={`badge ${status === 'Paid' ? 'paid' : 'unpaid'}`}>{status}</span>
}

export function Modal({ title, onClose, children, wide = false, busy = false, fallbackFocus, ariaLabel }) {
  return (
    <Dialog
      title={title}
      onClose={onClose}
      wide={wide}
      busy={busy}
      fallbackFocus={fallbackFocus}
      ariaLabel={ariaLabel}
    >
      {children}
    </Dialog>
  )
}

export function ConfirmModal({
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
    <ConfirmDialog
      title={title}
      message={message}
      confirmLabel={confirmLabel}
      cancelLabel={cancelLabel}
      danger={danger}
      busy={busy}
      fallbackFocus={fallbackFocus}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  )
}
