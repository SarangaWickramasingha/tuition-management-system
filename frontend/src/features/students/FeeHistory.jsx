import { useEffect, useState } from 'react'
import { EmptyState, ErrorNotice, StatusBadge } from '../../components/Common'
import { Dialog } from '../../components/Dialog'
import { MobileRecord } from '../../components/MobileRecord'
import { billing, dueDate, money } from '../../utils/formatters'
import { loadStudentHistory } from './studentApi'

export function FeeHistory({ student, onClose }) {
  const [state, setState] = useState({ studentId: null, records: null, busy: true, error: null })
  const [attempt, setAttempt] = useState(0)

  const studentId = student?.id

  useEffect(() => {
    if (!studentId) return undefined
    let active = true
    setState({ studentId, records: null, busy: true, error: null })

    Promise.resolve()
      .then(() => loadStudentHistory(studentId))
      .then(
        records => {
          if (active) {
            setState({
              studentId,
              records: Array.isArray(records) ? records : [],
              busy: false,
              error: null,
            })
          }
        },
        error => {
          if (active) {
            setState({ studentId, records: null, busy: false, error })
          }
        },
      )

    return () => {
      active = false
    }
  }, [studentId, attempt])

  if (!student) return null

  const enrolledIds = new Set((student.classes || []).map(Number))
  const records = state.studentId === studentId ? state.records : null
  const busy = state.studentId !== studentId || state.busy
  const error = state.studentId === studentId ? state.error : null

  return (
    <Dialog title="Fee history" onClose={onClose} wide>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          gap: '8px 16px',
          padding: '12px 14px',
          marginBottom: '16px',
          borderRadius: '10px',
          background: '#f3f7f2',
          border: '1px solid var(--line)',
        }}
      >
        <div>
          <strong style={{ display: 'block', color: '#122c27' }}>{student.full_name}</strong>
          <span style={{ fontSize: '13px', color: 'var(--muted)' }}>
            {student.student_id} · {student.grade}
          </span>
        </div>
        {Array.isArray(records) && (
          <span style={{ fontSize: '14px', color: 'var(--muted)', alignSelf: 'center' }}>
            {records.length} {records.length === 1 ? 'record' : 'records'}
          </span>
        )}
      </div>

      {error && (
        <ErrorNotice
          error={error.message || 'Unable to load fee history.'}
          onRetry={() => setAttempt(count => count + 1)}
        />
      )}

      {busy ? (
        <EmptyState>Loading fee history…</EmptyState>
      ) : error ? null : records && records.length ? (
        <div style={{ display: 'grid', gap: '12px' }}>
          {records.map(fee => {
            const isFormer = !enrolledIds.has(Number(fee.tuition_class))
            const classLabel = fee.class_name || `Class #${fee.tuition_class}`
            return (
              <MobileRecord
                key={fee.id}
                title={classLabel}
                subtitle={isFormer ? 'Former enrollment' : 'Current enrollment'}
                badge={<StatusBadge status={fee.status} />}
                fields={[
                  { label: 'Billing period', value: billing(fee) },
                  { label: 'Due from', value: dueDate(fee) },
                  { label: 'Saved amount', value: money(fee.amount) },
                  { label: 'Payment date', value: fee.paid_date || 'Not paid yet' },
                ]}
              />
            )
          })}
        </div>
      ) : (
        <EmptyState>No saved fees recorded for this student yet.</EmptyState>
      )}

      <div className="form-footer">
        <div className="form-actions">
          <button type="button" className="secondary-button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </Dialog>
  )
}

export default FeeHistory
