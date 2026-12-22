import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../../api'
import { ActionLink, EmptyState, ErrorNotice, Field, Modal, PageHeading, StatusBadge, Table } from '../../components/Common'
import { AddFee, ConfirmPayment } from './FeeDialogs'
import { useLoad } from '../../hooks/useLoad'
import { monthNames, billing, localDate, money, amountLabel, dueDate } from '../../utils/formatters'
import TeacherSummary from './TeacherSummary'
import { getFee } from './feeApi'

export default function Fees({ notify }) {
  const [params, setParams] = useSearchParams()
  const status = params.get('status') || 'All'
  const [classId, setClassId] = useState('All')
  const [fromPeriod, setFromPeriod] = useState('')
  const [toPeriod, setToPeriod] = useState('')
  const [tab, setTab] = useState('student')
  const [teacherPeriod, setTeacherPeriod] = useState(() => localDate().slice(0, 7))
  const [adding, setAdding] = useState(false)
  const [detail, setDetail] = useState(null)
  const [confirmPayment, setConfirmPayment] = useState(null)
  const [detailError, setDetailError] = useState('')
  const [detailBusy, setDetailBusy] = useState(false)
  const { data: rows, error, busy, run } = useLoad(api.fees)
  const classes = useLoad(api.classes)
  const currentMonth = localDate().slice(0, 7)

  function changeStatus(value) {
    setParams(value === 'All' ? {} : { status: value }, { replace: true })
  }

  function clearFilters() {
    changeStatus('All')
    setClassId('All')
    setFromPeriod('')
    setToPeriod('')
  }

  function saved(message) {
    setAdding(false)
    setConfirmPayment(null)
    notify(message)
    run()
  }

  async function openDetail(fee) {
    setDetailError('')
    setDetailBusy(true)
    setDetail(fee)
    try {
      setDetail(await getFee(fee.id))
    } catch (err) {
      setDetailError(err.message)
    } finally {
      setDetailBusy(false)
    }
  }

  const shown = (rows || []).filter(fee => {
    const period = dueDate(fee).slice(0, 7)
    return (status === 'All' || fee.status === status)
      && (classId === 'All' || fee.tuition_class === Number(classId))
      && (!fromPeriod || period >= fromPeriod)
      && (!toPeriod || period <= toPeriod)
  })
  const totalCents = shown.reduce((sum, fee) => sum + Math.round(Number(fee.amount) * 100), 0)
  const invalidRange = fromPeriod && toPeriod && fromPeriod > toPeriod

  return <>
    <PageHeading title="Fee tracker" description="Manage recorded fees and review teacher payments."
      action={tab === 'student' ? 'Add fee record' : null} onAction={() => setAdding(true)} />
    <div className="payment-tabs" role="tablist" aria-label="Payment type">
      <button role="tab" aria-selected={tab === 'student'} className={tab === 'student' ? 'payment-tab active' : 'payment-tab'} onClick={() => setTab('student')}>Student Payment</button>
      <button role="tab" aria-selected={tab === 'teacher'} className={tab === 'teacher' ? 'payment-tab active' : 'payment-tab'} onClick={() => setTab('teacher')}>Teacher Payment</button>
    </div>
    {tab === 'student' ? <>
      <div className="filters fee-filters">
        <Field label="Status"><select value={status} onChange={event => changeStatus(event.target.value)}>
          <option>All</option><option>Paid</option><option>Unpaid</option>
        </select></Field>
        <Field label="Class"><select value={classId} onChange={event => setClassId(event.target.value)}>
          <option value="All">All classes</option>
          {(classes.data || []).map(item => <option key={item.id} value={item.id}>{item.class_name}</option>)}
        </select></Field>
        <Field label="From month"><input type="month" value={fromPeriod} min="2000-01" max={toPeriod || '2200-12'} onChange={event => setFromPeriod(event.target.value)} /></Field>
        <Field label="To month"><input type="month" value={toPeriod} min={fromPeriod || '2000-01'} max="2200-12" onChange={event => setToPeriod(event.target.value)} /></Field>
        <button type="button" className="secondary-button" onClick={() => { setFromPeriod(currentMonth); setToPeriod(currentMonth) }}>Current month</button>
        <button type="button" className="text-action" onClick={clearFilters}>Clear filters</button>
      </div>
      <ErrorNotice error={classes.error} onRetry={classes.run} />
      {invalidRange ? <p className="form-error" role="alert">Choose an end month on or after the start month.</p>
        : error ? <ErrorNotice error={error} onRetry={run} />
        : busy ? <EmptyState>Loading fee records…</EmptyState>
        : <>
          <div className="section-title fee-total">
            <h2>Fee register</h2>
            <span>{shown.length} {shown.length === 1 ? 'record' : 'records'} · <strong>{money(totalCents / 100)}</strong></span>
          </div>
          {shown.length ? <Table headers={['Student', 'Class', 'Billing period', 'Due from', 'Amount (LKR)', 'Status', 'Paid date', 'Action']}>
            {shown.map(fee => <tr key={fee.id}>
              <td className="strong">{fee.student_name}</td><td>{fee.class_name}</td>
              <td>{billing(fee)}</td><td>{dueDate(fee)}</td><td className="strong">{amountLabel(fee.amount)}</td>
              <td><StatusBadge status={fee.status} /></td><td>{fee.paid_date || '—'}</td>
              <td>{fee.status === 'Unpaid'
                ? <ActionLink onClick={() => setConfirmPayment(fee)}>Mark paid</ActionLink>
                : <ActionLink onClick={() => openDetail(fee)}>View record</ActionLink>}</td>
            </tr>)}
          </Table> : <EmptyState>{rows?.length ? 'No fees match these filters.' : 'No fees recorded yet. Add a fee record to get started.'}</EmptyState>}
        </>}
      {adding && <AddFee classList={classes} initialClass={classId}
        initialPeriod={fromPeriod || toPeriod || currentMonth} onClose={() => setAdding(false)} onSaved={() => saved('Fee record created')} />}
      {confirmPayment && <ConfirmPayment fee={confirmPayment} onClose={() => setConfirmPayment(null)}
        onSaved={() => saved('Payment recorded')} />}
      {detail && <Modal title="Fee record" onClose={() => setDetail(null)}>{detailBusy ? <p>Loading fee record…</p> : detailError ? <p className="form-error" role="alert">{detailError}</p> : <div className="detail-list">
        <p><span>Student</span><strong>{detail.student_name} · {detail.student_code}</strong></p>
        <p><span>Class</span><strong>{detail.class_name}</strong></p>
        <p><span>Billing period</span><strong>{monthNames[detail.month - 1]} {detail.year}</strong></p>
        <p><span>Due from</span><strong>{dueDate(detail)}</strong></p>
        <p><span>Amount</span><strong>{money(detail.amount)}</strong></p>
        <p><span>Status</span><strong><StatusBadge status={detail.status} /></strong></p>
        <p><span>Paid date</span><strong>{detail.paid_date || '—'}</strong></p>
      </div>}</Modal>}
    </> : <>
      <div className="filters">
        <Field label="Billing period">
          <input type="month" min="2000-01" max="2200-12" value={teacherPeriod} onChange={e => setTeacherPeriod(e.target.value)} />
        </Field>
        <button type="button" className="secondary-button" onClick={() => setTeacherPeriod(currentMonth)}>Current month</button>
      </div>
      {teacherPeriod && <TeacherSummary key={teacherPeriod} period={teacherPeriod} />}
    </>}
  </>
}
