import { useEffect, useState } from 'react'
import { ConfirmModal, EmptyState, ErrorNotice, Field, SectionTitle, Table } from '../../components/Common'
import { can } from '../auth/session'
import { money, monthNames } from '../../utils/formatters'
import StatementDetails from './StatementDetails'
import { createAdjustment, createRequestKey, finalizeStatement, loadPreview, loadStatements } from './reportApi'

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/

function formatPeriodLabel(period) {
  const [year, month] = String(period || '').split('-').map(Number)
  const name = monthNames[(month || 1) - 1]
  return name && year ? `${name} ${year}` : period
}

function emptyDraft() {
  return { amount: '', reason: '', requestKey: null, error: '', success: '' }
}

export default function TeacherSummary({ period, account, onAuditChange }) {
  const [state, setState] = useState({
    period: null,
    status: 'loading', // 'loading' | 'ready' | 'denied' | 'error'
    preview: null,
    errorMessage: '',
    statementsStatus: 'loading', // 'loading' | 'ready' | 'denied' | 'error'
    statements: [],
    statementsError: '',
  })
  const [reloadTick, setReloadTick] = useState(0)
  const [confirmTeacher, setConfirmTeacher] = useState(null)
  const [finalizing, setFinalizing] = useState(false)
  const [finalizeError, setFinalizeError] = useState('')
  const [finalizeSuccess, setFinalizeSuccess] = useState('')
  const [drafts, setDrafts] = useState({})
  const [submittingStatementId, setSubmittingStatementId] = useState(null)

  const validPeriod = PERIOD_RE.test(String(period || ''))
  const canFinalize = can(account, 'statements.finalize')

  useEffect(() => {
    setConfirmTeacher(null)
    setFinalizeError('')
    setFinalizeSuccess('')
  }, [period])

  useEffect(() => {
    if (!validPeriod) return undefined

    let active = true
    setState({
      period,
      status: 'loading',
      preview: null,
      errorMessage: '',
      statementsStatus: 'loading',
      statements: [],
      statementsError: '',
    })

    loadPreview(period)
      .then(data => {
        if (!active) return
        setState(current => current.period === period
          ? { ...current, status: 'ready', preview: data, errorMessage: '' }
          : current)
      })
      .catch(error => {
        if (!active) return
        if (error?.status === 403) {
          setState(current => current.period === period
            ? {
                ...current,
                status: 'denied',
                preview: null,
                errorMessage: 'You do not have permission to view this payout preview.',
              }
            : current)
        } else {
          setState(current => current.period === period
            ? {
                ...current,
                status: 'error',
                preview: null,
                errorMessage: error?.message || 'Unable to load payout preview.',
              }
            : current)
        }
      })

    loadStatements(period)
      .then(data => {
        if (!active) return
        setState(current => current.period === period
          ? {
              ...current,
              statementsStatus: 'ready',
              statements: Array.isArray(data) ? data : [],
              statementsError: '',
            }
          : current)
      })
      .catch(error => {
        if (!active) return
        if (error?.status === 403) {
          setState(current => current.period === period
            ? {
                ...current,
                statementsStatus: 'denied',
                statements: [],
                statementsError: 'You do not have permission to view finalized statements.',
              }
            : current)
        } else {
          setState(current => current.period === period
            ? {
                ...current,
                statementsStatus: 'error',
                statements: [],
                statementsError: error?.message || 'Unable to load finalized statements.',
              }
            : current)
        }
      })

    return () => { active = false }
  }, [period, validPeriod, reloadTick])

  if (!validPeriod) {
    return <EmptyState>Select a billing period to view the payout preview.</EmptyState>
  }
  // Never render data, errors, or access notices belonging to a previous period.
  if (state.period !== period || state.status === 'loading') {
    return <div role="status" aria-live="polite"><EmptyState>Loading payout preview…</EmptyState></div>
  }
  if (state.status === 'denied') {
    return <div className="error-notice" role="alert">{state.errorMessage}</div>
  }
  if (state.status === 'error') {
    return <ErrorNotice error={state.errorMessage} onRetry={() => setReloadTick(value => value + 1)} />
  }
  if (!state.preview) {
    return <div role="status" aria-live="polite"><EmptyState>Loading payout preview…</EmptyState></div>
  }

  const teacherSummary = state.preview
  const percentage = Number(teacherSummary.commission_percentage ?? 0)
  const payoutPercentage = Number((100 - percentage).toFixed(2))
  const teachers = Array.isArray(teacherSummary.teachers) ? teacherSummary.teachers : []
  const classes = Array.isArray(teacherSummary.classes) ? teacherSummary.classes : []
  const totals = teacherSummary.totals || {}
  const finalizedByTeacher = new Set(state.statements.map(statement => statement.teacher_id))
  const periodLabel = formatPeriodLabel(period)

  async function handleFinalizeConfirm() {
    if (!confirmTeacher || finalizing) return
    setFinalizing(true)
    setFinalizeError('')
    setFinalizeSuccess('')
    try {
      await finalizeStatement(confirmTeacher.teacher_id, period)
      setConfirmTeacher(null)
      setFinalizeSuccess(`Statement finalized for ${confirmTeacher.teacher_name} (${periodLabel}).`)
      setReloadTick(value => value + 1)
      onAuditChange?.()
    } catch (error) {
      setConfirmTeacher(null)
      setFinalizeError(error?.message || 'Unable to finalize statement.')
    } finally {
      setFinalizing(false)
    }
  }

  function updateDraft(statementId, field, value) {
    setDrafts(current => {
      const existing = current[statementId] || emptyDraft()
      return {
        ...current,
        [statementId]: {
          ...existing,
          [field]: value,
          // Regenerate the key only when the user edits the payload after an attempt.
          requestKey: null,
          error: '',
          success: '',
        },
      }
    })
  }

  async function handleAdjustmentSubmit(event, statementId) {
    event.preventDefault()
    if (submittingStatementId === statementId) return
    const draft = drafts[statementId] || emptyDraft()
    const amount = draft.amount.trim()
    const reason = draft.reason.trim()
    if (!amount || !reason) {
      setDrafts(current => ({
        ...current,
        [statementId]: {
          ...draft,
          error: 'Enter both an adjustment amount and a reason.',
          success: '',
        },
      }))
      return
    }

    const requestKey = draft.requestKey || createRequestKey(statementId)
    setDrafts(current => ({
      ...current,
      [statementId]: { ...draft, requestKey, error: '', success: '' },
    }))
    setSubmittingStatementId(statementId)

    try {
      await createAdjustment(statementId, { amount, reason, requestKey })
      setDrafts(current => ({
        ...current,
        [statementId]: { ...emptyDraft(), success: 'Adjustment recorded.' },
      }))
      setReloadTick(value => value + 1)
      onAuditChange?.()
    } catch (error) {
      setDrafts(current => ({
        ...current,
        [statementId]: {
          ...draft,
          requestKey,
          error: error?.message || 'Unable to record adjustment.',
          success: '',
        },
      }))
    } finally {
      setSubmittingStatementId(null)
    }
  }

  const teacherHeaders = ['Teacher', 'Total collected', `Commission (${percentage}%)`, `Teacher payout (${payoutPercentage}%)`]
  if (canFinalize) teacherHeaders.push('Statement')

  return <div className="settings-layout">
    <section className="settings-section" aria-labelledby="payout-preview-heading">
      <div className="section-title">
        <h2 id="payout-preview-heading">Teacher payment summary <span className="badge unpaid">Preview</span></h2>
        <span>{teachers.length} {teachers.length === 1 ? 'teacher' : 'teachers'}</span>
      </div>
      <p>
        Live calculation from currently recorded paid fees and the active commission rate.
        Finalizing records the amount due for that teacher and period as a permanent statement.
      </p>
      {finalizeError && <p className="form-error" role="alert">{finalizeError}</p>}
      {finalizeSuccess && <p className="form-success" role="status">{finalizeSuccess}</p>}
      <div className="stat-grid teacher-payment-totals">
        <article className="stat-card"><span>Total collected</span><strong>{money(totals.total_collected)}</strong></article>
        <article className="stat-card"><span>System commission ({percentage}%)</span><strong>{money(totals.system_commission)}</strong></article>
        <article className="stat-card"><span>Total teacher payout ({payoutPercentage}%)</span><strong>{money(totals.teacher_payout)}</strong></article>
      </div>
      <SectionTitle title="Payout per teacher" count={teachers.length} />
      {teachers.length
        ? <Table headers={teacherHeaders}>
            {teachers.map(teacher => {
              const isFinalized = finalizedByTeacher.has(teacher.teacher_id)
              return (
                <tr key={teacher.teacher_id}>
                  <td className="strong">{teacher.teacher_name}</td>
                  <td>{money(teacher.total_collected)}</td>
                  <td>{money(teacher.system_commission)}</td>
                  <td className="strong">{money(teacher.teacher_payout)}</td>
                  {canFinalize && (
                    <td>
                      {isFinalized
                        ? <span className="badge paid">Finalized</span>
                        : (
                            <button
                              type="button"
                              className="primary-button"
                              disabled={finalizing}
                              onClick={() => {
                                setFinalizeError('')
                                setFinalizeSuccess('')
                                setConfirmTeacher(teacher)
                              }}
                            >
                              Finalize
                            </button>
                          )}
                    </td>
                  )}
                </tr>
              )
            })}
          </Table>
        : <EmptyState>No payout preview records for this period.</EmptyState>}
      <SectionTitle title="Payment by class" count={classes.length} />
      {classes.length
        ? <Table headers={['Class', 'Subject', 'Teacher', 'Enrolled students', 'Total collected', `Commission (${percentage}%)`, `Teacher payout (${payoutPercentage}%)`]}>
            {classes.map(item => (
              <tr key={item.class_id}>
                <td className="strong">{item.class_name}</td>
                <td>{item.subject}</td>
                <td>{item.teacher_name}</td>
                <td>{item.enrolled_students}</td>
                <td>{money(item.total_collected)}</td>
                <td>{money(item.system_commission)}</td>
                <td className="strong">{money(item.teacher_payout)}</td>
              </tr>
            ))}
          </Table>
        : <EmptyState>No classes found for this period.</EmptyState>}
    </section>

    <section className="settings-section" aria-labelledby="finalized-statements-heading">
      <div className="section-title">
        <h2 id="finalized-statements-heading">Finalized statements</h2>
        {state.statementsStatus === 'ready' && (
          <span>{state.statements.length} {state.statements.length === 1 ? 'statement' : 'statements'}</span>
        )}
      </div>
      <p>Stored statement snapshots preserve historical figures independently from the live preview above.</p>

      {state.statementsStatus === 'loading' && (
        <div role="status" aria-live="polite"><EmptyState>Loading finalized statements…</EmptyState></div>
      )}
      {state.statementsStatus === 'denied' && (
        <div className="error-notice" role="alert">{state.statementsError}</div>
      )}
      {state.statementsStatus === 'error' && (
        <ErrorNotice error={state.statementsError} onRetry={() => setReloadTick(value => value + 1)} />
      )}
      {state.statementsStatus === 'ready' && state.statements.length === 0 && (
        <EmptyState>No finalized statements for this period yet.</EmptyState>
      )}
      {state.statementsStatus === 'ready' && state.statements.length > 0 && (
        <div className="settings-layout">
          {state.statements.map(statement => {
            const draft = drafts[statement.id] || emptyDraft()
            const busy = submittingStatementId === statement.id
            return (
              <StatementDetails key={statement.id} statement={statement}>
                {canFinalize && (
                  <form className="settings-form" onSubmit={event => handleAdjustmentSubmit(event, statement.id)} noValidate>
                    <SectionTitle title="Add adjustment" />
                    <div className="settings-fields">
                      <Field label={`Adjustment amount (${statement.snapshot?.currency || 'LKR'})`}>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="-50.00"
                          value={draft.amount}
                          disabled={busy}
                          onChange={event => updateDraft(statement.id, 'amount', event.target.value)}
                          aria-label={`Adjustment amount for statement ${statement.id}`}
                        />
                      </Field>
                      <Field label="Reason">
                        <input
                          type="text"
                          placeholder="Reason for adjustment"
                          value={draft.reason}
                          disabled={busy}
                          onChange={event => updateDraft(statement.id, 'reason', event.target.value)}
                          aria-label={`Adjustment reason for statement ${statement.id}`}
                        />
                      </Field>
                    </div>
                    {draft.error && <p className="form-error" role="alert">{draft.error}</p>}
                    {draft.success && <p className="form-success" role="status">{draft.success}</p>}
                    <div>
                      <button type="submit" className="secondary-button" disabled={busy}>
                        {busy ? 'Recording…' : 'Record adjustment'}
                      </button>
                    </div>
                  </form>
                )}
              </StatementDetails>
            )
          })}
        </div>
      )}
    </section>

    {confirmTeacher && (
      <ConfirmModal
        title="Finalize statement"
        message={`Finalizing records the amount due of ${money(confirmTeacher.teacher_payout)} for ${confirmTeacher.teacher_name} for ${periodLabel} as a permanent statement snapshot.`}
        confirmLabel="Confirm finalization"
        busy={finalizing}
        onConfirm={handleFinalizeConfirm}
        onCancel={() => setConfirmTeacher(null)}
      />
    )}
  </div>
}
