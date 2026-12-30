import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../../api'
import { ActionLink, EmptyState, ErrorNotice, PageHeading, StatusBadge, Table } from '../../components/Common'
import { ConfirmPayment } from '../fees/FeeDialogs'
import { useLoad } from '../../hooks/useLoad'
import { amountLabel, billing, colomboDateLabel, colomboWeekday, money } from '../../utils/formatters'
import Schedule from './Schedule'

export default function Dashboard({ notify }) {
  const navigate = useNavigate()
  const { data, error, busy, run } = useLoad(api.dashboard)
  const today = colomboWeekday()
  const [view, setView] = useState('today')
  const [pendingFee, setPendingFee] = useState(null)
  const unpaidHeading = useRef(null)
  const focusAfterPayment = useRef(false)
  const ratio = data?.total_fees_count ? Math.round(data.paid_fees_count / data.total_fees_count * 100) : 0

  const scheduleLoader = useMemo(() => {
    const params = view === 'today' ? `?day=${encodeURIComponent(today)}` : ''
    const loader = () => api.classes(params)
    loader.getCachedData = () => api.classes.getCachedData(params)
    loader.cacheKey = () => api.classes.cacheKey(params)
    return loader
  }, [view, today])
  const schedule = useLoad(scheduleLoader)

  useEffect(() => {
    if (focusAfterPayment.current && !busy && !pendingFee) {
      focusAfterPayment.current = false
      unpaidHeading.current?.focus()
    }
  }, [busy, pendingFee])

  function paymentSaved() {
    focusAfterPayment.current = true
    setPendingFee(null)
    notify('Payment recorded')
    run()
  }

  return <>
    <PageHeading title="Office overview" description={colomboDateLabel()} action="Open fee tracker" onAction={() => navigate('/fees')} />
    {error ? <ErrorNotice error={error} onRetry={run} /> : busy || !data ? <EmptyState>Loading dashboard…</EmptyState> : <>
      <div className="stat-grid">
        {[['Students', data.total_students], ['Teachers', data.total_teachers], ['Classes', data.total_classes], ['Unpaid fees', data.unpaid_fees_count]].map(([label, value]) =>
          <article className="stat-card" key={label}><span>{label}</span><strong>{value}</strong></article>)}
      </div>
      <section className="collection-card">
        <div>
          <h2>Fee collection</h2>
          <p>{data.paid_fees_count} of {data.total_fees_count} recorded fees paid{data.total_fees_count > 0 && ` (${ratio}%)`}</p>
        </div>
        <div className="collection-data">
          <div><strong>{money(data.paid_amount)} paid</strong><strong>{money(data.unpaid_amount)} outstanding</strong></div>
          <div className="progress"><span style={{ width: `${ratio}%` }} /></div>
        </div>
      </section>
    </>}
    <Schedule
      classes={schedule.data}
      busy={schedule.busy}
      error={schedule.error}
      onRetry={schedule.run}
      view={view}
      onViewChange={setView}
      today={today}
      dateLabel={colomboDateLabel()}
    />
    {!busy && !error && data && <>
      <div className="section-title fee-total">
        <h2 ref={unpaidHeading} tabIndex={-1}>Unpaid fees ({data.unpaid_fees_count})</h2>
        <ActionLink onClick={() => navigate('/fees?status=Unpaid')}>Review unpaid fees</ActionLink>
      </div>
      {data.unpaid_fees.length
        ? <Table headers={['Student', 'Class', 'Billing period', 'Amount (LKR)', 'Status', 'Action']}>
          {data.unpaid_fees.map(fee => <tr key={fee.id}>
            <td className="strong">{fee.student_name}</td><td>{fee.class_name}</td><td>{billing(fee)}</td>
            <td className="strong">{amountLabel(fee.amount)}</td>
            <td><StatusBadge status={fee.status} /></td>
            <td><ActionLink onClick={() => setPendingFee(fee)}>Mark paid</ActionLink></td>
          </tr>)}
        </Table>
        : <EmptyState>No recorded fees are outstanding.</EmptyState>}
    </>}
    {pendingFee && <ConfirmPayment fee={pendingFee} onSaved={paymentSaved} onClose={() => setPendingFee(null)} />}
  </>
}
