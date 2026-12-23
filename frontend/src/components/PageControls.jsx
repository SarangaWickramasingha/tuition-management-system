export function PageControls({ page = 1, pageSize = 20, count = 0, busy = false, onPageChange }) {
  const totalPages = Math.max(1, Math.ceil((count || 0) / pageSize))
  if (!count || (totalPages <= 1 && page <= 1)) return null

  const start = Math.min((page - 1) * pageSize + 1, count)
  const end = Math.min(page * pageSize, count)

  return (
    <nav
      aria-label="Pagination"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '12px',
        margin: '12px 0 28px',
      }}
    >
      <span style={{ color: 'var(--muted)', fontSize: '14px' }}>
        Showing {start}–{end} of {count} · Page {page} of {totalPages}
      </span>
      <div style={{ display: 'flex', gap: '8px' }}>
        <button
          type="button"
          className="secondary-button"
          style={{ minHeight: '44px', height: '44px' }}
          disabled={busy || page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          Previous
        </button>
        <button
          type="button"
          className="secondary-button"
          style={{ minHeight: '44px', height: '44px' }}
          disabled={busy || page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next
        </button>
      </div>
    </nav>
  )
}

export default PageControls
