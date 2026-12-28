import { useEffect, useState } from 'react'
import { EmptyState, ErrorNotice, Field } from '../../components/Common'
import { getAuditHistory } from './settingsApi'

const ACTION_LABELS = {
  payment_recorded: 'Payment recorded',
  commission_updated: 'Commission updated',
  settings_updated: 'Settings updated',
  fee_created: 'Fee charge created',
  fee_updated: 'Fee updated',
}

const ENTITY_LABELS = {
  FeeRecord: 'Fee record',
  SystemSettings: 'System settings',
  Student: 'Student',
  Class: 'Class',
  Teacher: 'Teacher',
  TeacherAccount: 'Teacher account',
}

const CHANGE_LABELS = {
  status: 'Status',
  paid_date: 'Paid date',
  amount: 'Amount',
  commission_percentage: 'Commission (%)',
  previous_rate: 'Previous rate (%)',
  month: 'Month',
  year: 'Year',
  teacher_id: 'Teacher ID',
  currency: 'Currency',
}

const BASE_ACTIONS = Object.keys(ACTION_LABELS)

const dateTimeFormat = new Intl.DateTimeFormat('en-LK', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

function humanize(value) {
  if (!value) return 'Unknown'
  const text = String(value).replace(/[_.]+/g, ' ').trim()
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : 'Unknown'
}

export function formatActionLabel(action) {
  return ACTION_LABELS[action] || humanize(action)
}

export function formatEntityLabel(entity) {
  return ENTITY_LABELS[entity] || humanize(entity)
}

function formatChangeLabel(key) {
  return CHANGE_LABELS[key] || humanize(key)
}

function formatTimestamp(value) {
  if (!value) return '—'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return String(value)
  return dateTimeFormat.format(parsed)
}

function ChangesList({ changes }) {
  const entries = changes && typeof changes === 'object' ? Object.entries(changes) : []
  if (entries.length === 0) return <span className="audit-muted">No details</span>
  return (
    <ul className="audit-changes">
      {entries.map(([key, value]) => (
        <li key={key}>
          <span className="audit-change-key">{formatChangeLabel(key)}:</span>{' '}
          <span className="audit-change-value">{String(value)}</span>
        </li>
      ))}
    </ul>
  )
}

export default function AuditHistory({ refreshKey = 0 }) {
  const [selectedAction, setSelectedAction] = useState('')
  const [knownActions, setKnownActions] = useState(BASE_ACTIONS)
  const [events, setEvents] = useState([])
  const [status, setStatus] = useState('loading') // 'loading' | 'ready' | 'denied' | 'error'
  const [errorMessage, setErrorMessage] = useState('')
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let active = true
    setStatus('loading')
    setErrorMessage('')

    getAuditHistory({ action: selectedAction })
      .then(data => {
        if (!active) return
        const rows = Array.isArray(data) ? data : []
        setEvents(rows)
        setKnownActions(current => {
          const next = new Set(current)
          let changed = false
          for (const row of rows) {
            if (row?.action && !next.has(row.action)) {
              next.add(row.action)
              changed = true
            }
          }
          return changed ? Array.from(next) : current
        })
        setStatus('ready')
      })
      .catch(error => {
        if (!active) return
        if (error?.status === 403) {
          setEvents([])
          setStatus('denied')
          setErrorMessage('You do not have permission to view audit history.')
        } else {
          setEvents([])
          setStatus('error')
          setErrorMessage(error?.message || 'Unable to load audit history.')
        }
      })

    return () => { active = false }
  }, [selectedAction, reloadTick, refreshKey])

  const retry = () => setReloadTick(value => value + 1)

  return (
    <section className="settings-section audit-section" aria-labelledby="audit-history-heading">
      <div className="audit-header">
        <div className="settings-section-heading">
          <h2 id="audit-history-heading">Audit history</h2>
          <p>Read-only record of sensitive account, fee, and settings changes.</p>
        </div>
        {status === 'ready' && (
          <span className="audit-count">{events.length} {events.length === 1 ? 'event' : 'events'}</span>
        )}
      </div>

      <div className="audit-toolbar">
        <Field label="Action" className="audit-filter-field">
          <select
            aria-label="Filter audit history by action"
            value={selectedAction}
            onChange={event => setSelectedAction(event.target.value)}
            disabled={status === 'denied'}
          >
            <option value="">All actions</option>
            {knownActions.map(action => (
              <option key={action} value={action}>{formatActionLabel(action)}</option>
            ))}
          </select>
        </Field>
        {status !== 'denied' && (
          <button
            className="secondary-button audit-refresh"
            type="button"
            onClick={retry}
            disabled={status === 'loading'}
          >
            {status === 'loading' ? 'Refreshing…' : 'Refresh'}
          </button>
        )}
      </div>

      {status === 'loading' && (
        <div role="status" aria-live="polite">
          <EmptyState>Loading audit history…</EmptyState>
        </div>
      )}

      {status === 'denied' && (
        <div className="audit-denied" role="alert">
          <strong>Access restricted</strong>
          <p>{errorMessage}</p>
        </div>
      )}

      {status === 'error' && (
        <ErrorNotice error={errorMessage} onRetry={retry} />
      )}

      {status === 'ready' && events.length === 0 && (
        <EmptyState>
          {selectedAction
            ? 'No audit events match the selected action.'
            : 'No audit events recorded yet.'}
        </EmptyState>
      )}

      {status === 'ready' && events.length > 0 && (
        <div className="audit-table-wrap">
          <table className="audit-table">
            <thead>
              <tr>
                <th scope="col">Date &amp; time</th>
                <th scope="col">Actor</th>
                <th scope="col">Action</th>
                <th scope="col">Record</th>
                <th scope="col">Entity ID</th>
                <th scope="col">Changes</th>
              </tr>
            </thead>
            <tbody>
              {events.map(event => (
                <tr key={event.id}>
                  <td data-label="Date & time">
                    <time dateTime={event.created_at}>{formatTimestamp(event.created_at)}</time>
                  </td>
                  <td data-label="Actor" className="audit-actor">
                    {event.actor || <span className="audit-muted">System / removed</span>}
                  </td>
                  <td data-label="Action">
                    <span className="audit-action-badge" title={event.action}>
                      {formatActionLabel(event.action)}
                    </span>
                  </td>
                  <td data-label="Record" title={event.entity}>
                    {formatEntityLabel(event.entity)}
                  </td>
                  <td data-label="Entity ID" className="audit-entity-id">
                    {event.entity_id || '—'}
                  </td>
                  <td data-label="Changes">
                    <ChangesList changes={event.changes} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
