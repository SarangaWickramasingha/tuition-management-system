function normalizeField(entry) {
  if (Array.isArray(entry)) {
    return { label: entry[0], value: entry[1] }
  }
  return { label: entry?.label ?? '', value: entry?.value ?? '' }
}

export function MobileRecord({ title, subtitle, badge, fields = [], action, className = '' }) {
  const rows = (fields || []).map(normalizeField)

  return (
    <article
      className={`mobile-record ${className}`.trim()}
      style={{
        border: '1px solid var(--line)',
        borderRadius: '11px',
        background: 'var(--surface, #fff)',
        padding: '14px 16px',
        display: 'grid',
        gap: '10px',
        minWidth: 0,
      }}
    >
      <div
        className="mobile-record-header"
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <h3
            className="mobile-record-title"
            style={{ margin: 0, fontSize: '16px', color: '#122c27', overflowWrap: 'anywhere' }}
          >
            {title}
          </h3>
          {subtitle && (
            <div
              className="mobile-record-subtitle"
              style={{
                marginTop: '2px',
                fontSize: '13px',
                color: 'var(--muted)',
                fontFamily: 'var(--font-mono, monospace)',
                overflowWrap: 'anywhere',
              }}
            >
              {subtitle}
            </div>
          )}
        </div>
        {badge && <div className="mobile-record-badge" style={{ flex: 'none' }}>{badge}</div>}
      </div>

      {rows.length > 0 && (
        <dl
          className="mobile-record-fields"
          style={{
            margin: 0,
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
            gap: '8px 14px',
          }}
        >
          {rows.map(({ label, value }, index) => (
            <div key={`${label}-${index}`} className="mobile-record-field" style={{ minWidth: 0 }}>
              <dt style={{ fontSize: '12px', fontWeight: 700, color: 'var(--muted)' }}>{label}</dt>
              <dd style={{ margin: '2px 0 0', fontSize: '14px', color: '#173f36', overflowWrap: 'anywhere' }}>
                {value === '' || value === null || value === undefined ? '—' : value}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {action && (
        <div
          className="mobile-record-actions"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '10px',
            alignItems: 'center',
            paddingTop: '8px',
            borderTop: '1px solid var(--line)',
          }}
        >
          {action}
        </div>
      )}
    </article>
  )
}

export default MobileRecord
