import { useEffect, useState } from 'react'
import { EmptyState, ErrorNotice, SectionTitle, Table } from '../../components/Common'
import { money } from '../../utils/formatters'
import { loadPreview } from './reportApi'

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/

export default function TeacherSummary({ period }) {
  const [state, setState] = useState({
    period: null,
    status: 'loading', // 'loading' | 'ready' | 'denied' | 'error'
    data: null,
    errorMessage: '',
  })
  const [reloadTick, setReloadTick] = useState(0)

  const validPeriod = PERIOD_RE.test(String(period || ''))

  useEffect(() => {
    if (!validPeriod) return undefined

    let active = true
    setState({ period, status: 'loading', data: null, errorMessage: '' })

    loadPreview(period)
      .then(data => {
        if (!active) return
        setState({ period, status: 'ready', data, errorMessage: '' })
      })
      .catch(error => {
        if (!active) return
        if (error?.status === 403) {
          setState({
            period,
            status: 'denied',
            data: null,
            errorMessage: 'You do not have permission to view this payout preview.',
          })
        } else {
          setState({
            period,
            status: 'error',
            data: null,
            errorMessage: error?.message || 'Unable to load payout preview.',
          })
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
  if (!state.data) {
    return <div role="status" aria-live="polite"><EmptyState>Loading payout preview…</EmptyState></div>
  }

  const teacherSummary = state.data
  const percentage = Number(teacherSummary.commission_percentage ?? 0)
  const payoutPercentage = Number((100 - percentage).toFixed(2))
  const teachers = Array.isArray(teacherSummary.teachers) ? teacherSummary.teachers : []
  const classes = Array.isArray(teacherSummary.classes) ? teacherSummary.classes : []
  const totals = teacherSummary.totals || {}

  return <>
    <div className="section-title">
      <h2>Teacher payment summary <span className="badge unpaid">Preview</span></h2>
      <span>{teachers.length} {teachers.length === 1 ? 'teacher' : 'teachers'}</span>
    </div>
    <div className="stat-grid teacher-payment-totals">
      <article className="stat-card"><span>Total collected</span><strong>{money(totals.total_collected)}</strong></article>
      <article className="stat-card"><span>System commission ({percentage}%)</span><strong>{money(totals.system_commission)}</strong></article>
      <article className="stat-card"><span>Total teacher payout ({payoutPercentage}%)</span><strong>{money(totals.teacher_payout)}</strong></article>
    </div>
    <SectionTitle title="Payout per teacher" count={teachers.length} />
    {teachers.length
      ? <Table headers={['Teacher', 'Total collected', `Commission (${percentage}%)`, `Teacher payout (${payoutPercentage}%)`]}>
          {teachers.map(teacher => (
            <tr key={teacher.teacher_id}>
              <td className="strong">{teacher.teacher_name}</td>
              <td>{money(teacher.total_collected)}</td>
              <td>{money(teacher.system_commission)}</td>
              <td className="strong">{money(teacher.teacher_payout)}</td>
            </tr>
          ))}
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
  </>
}
