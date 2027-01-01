import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../../api'
import { ActionLink, EmptyState, ErrorNotice, PageHeading, StatusBadge, Table } from '../../components/Common'
import { MobileRecord } from '../../components/MobileRecord'
import { ConfirmPayment } from '../fees/FeeDialogs'
import { useLoad } from '../../hooks/useLoad'
import { useIsPhone } from '../../hooks/useIsPhone'
import { amountLabel, billing, colomboDateLabel, colomboWeekday, money } from '../../utils/formatters'
import Schedule from './Schedule'
import './dashboard.css'

export default function Dashboard({ notify }) {
  const isPhone = useIsPhone()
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

  function markPaid(fee) {
    return <ActionLink onClick={() => setPendingFee(fee)}>Mark paid</ActionLink>
  }

  return <>
    <PageHeading title="Office overview" description={colomboDateLabel()} action="Open fee tracker" onAction={() => navigate('/fees')} />
    {error ? <ErrorNotice error={error} onRetry={run} /> : busy || !data ? <EmptyState>Loading dashboard…</EmptyState> : <>
      <section className="collection-card dashboard-balance">
        <div>
          <h2>{money(data.unpaid_amount)} outstanding</h2>
          {data.total_fees_count > 0
            ? <><p>{data.paid_fees_count} of {data.total_fees_count} recorded fees paid</p><p>{money(data.paid_amount)} collected</p></>
            : <p>No fees recorded yet.</p>}
        </div>
        {data.total_fees_count > 0 && <div className="fee-completion" role="progressbar"
          aria-label="Recorded fees paid" aria-valuemin={0} aria-valuemax={100} aria-valuenow={ratio}
          style={{ '--paid': `${ratio}%` }}><span>{ratio}%</span></div>}
      </section>
      <div className="stat-grid">
        {[['Students', data.total_students], ['Teachers', data.total_teachers], ['Classes', data.total_classes], ['Unpaid fees', data.unpaid_fees_count]].map(([label, value]) =>
          <article className="stat-card" key={label}><span>{label}</span><strong>{value}</strong></article>)}
      </div>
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
      {data.unpaid_fees.length === 0
        ? data.total_fees_count > 0 && <EmptyState>No recorded fees are outstanding.</EmptyState>
        : isPhone ? <div className="dashboard-fee-records">
          {data.unpaid_fees.map(fee => <MobileRecord key={fee.id} title={fee.student_name}
            subtitle={fee.class_name} badge={<StatusBadge status={fee.status} />}
            fields={[[ 'Billing period', billing(fee)], ['Amount', money(fee.amount)]]}
            action={markPaid(fee)} />)}
        </div>
        : <Table headers={['Student', 'Class', 'Billing period', 'Amount (LKR)', 'Status', 'Action']}>
          {data.unpaid_fees.map(fee => <tr key={fee.id}>
            <td className="strong">{fee.student_name}</td><td>{fee.class_name}</td><td>{billing(fee)}</td>
            <td className="strong">{amountLabel(fee.amount)}</td>
            <td><StatusBadge status={fee.status} /></td>
            <td>{markPaid(fee)}</td>
          </tr>)}
        </Table>}
    </>}
    {pendingFee && <ConfirmPayment fee={pendingFee} onSaved={paymentSaved} onClose={() => setPendingFee(null)} />}
  </>
}
