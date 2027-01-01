import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../../api'
import { ActionLink, EmptyState, ErrorNotice, Field, Modal, PageHeading, StatusBadge, Table } from '../../components/Common'
import { MobileRecord } from '../../components/MobileRecord'
import { AddFee, ConfirmPayment } from './FeeDialogs'
import { useLoad } from '../../hooks/useLoad'
import { useIsPhone } from '../../hooks/useIsPhone'
import { monthNames, billing, localDate, money, amountLabel, dueDate } from '../../utils/formatters'
import TeacherSummary from './TeacherSummary'
import { feeFilters, getFee } from './feeApi'
import { usePagedList } from '../../hooks/usePagedList'
import PageControls from '../../components/PageControls'
import { can } from '../auth/session'
import './fees.css'

export default function Fees({ account, notify }) {
  const isOffice = can(account, 'office')
  const canSwitchReports = isOffice && can(account, 'reports.all')
  const [tab, setTab] = useState('student')
  const [adding, setAdding] = useState(false)
  const [teacherPeriod, setTeacherPeriod] = useState(() => localDate().slice(0, 7))
  const showStudent = isOffice && (!canSwitchReports || tab === 'student')

  return <>
    <PageHeading title={isOffice ? 'Fee tracker' : 'My payments'}
      description={showStudent ? 'Manage student fees and track outstanding payments.' : 'View monthly payout previews and finalized statements.'}
      action={showStudent ? 'Add fee record' : null} onAction={() => setAdding(true)} />
    {canSwitchReports && <div className="payment-tabs" role="tablist" aria-label="Payment type">
      <button role="tab" aria-selected={showStudent} className={showStudent ? 'payment-tab active' : 'payment-tab'} onClick={() => setTab('student')}>Student Payment</button>
      <button role="tab" aria-selected={!showStudent} className={!showStudent ? 'payment-tab active' : 'payment-tab'} onClick={() => setTab('teacher')}>Teacher Payment</button>
    </div>}
    {showStudent ? <StudentFees notify={notify} adding={adding} closeAdd={() => setAdding(false)} />
      : <TeacherPayments account={account} teacherPeriod={teacherPeriod} setTeacherPeriod={setTeacherPeriod} />}
  </>
}

function StudentFees({ notify, adding, closeAdd }) {
  const [params, setParams] = useSearchParams()
  const status = params.get('status') || 'All'
  const [classId, setClassId] = useState('All')
  const [fromPeriod, setFromPeriod] = useState('')
  const [toPeriod, setToPeriod] = useState('')
  const [detail, setDetail] = useState(null)
  const [confirmPayment, setConfirmPayment] = useState(null)
  const statusFilter = useRef(null)
  const paymentSaved = useRef(false)
  const [detailError, setDetailError] = useState('')
  const [detailBusy, setDetailBusy] = useState(false)
  const filters = feeFilters(status, classId, fromPeriod, toPeriod)
  const [registerVersion, setRegisterVersion] = useState(0)
  const classes = useLoad(api.classes)
  const currentMonth = localDate().slice(0, 7)

  useEffect(() => {
    // The paid row can disappear on refresh. Cancel still returns to Mark paid.
    if (!confirmPayment && paymentSaved.current) {
      paymentSaved.current = false
      statusFilter.current?.focus()
    }
  }, [confirmPayment])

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
    paymentSaved.current = Boolean(confirmPayment)
    closeAdd()
    setConfirmPayment(null)
    notify(message)
    setRegisterVersion(value => value + 1)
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

  const invalidRange = fromPeriod && toPeriod && fromPeriod > toPeriod

  return <>
      <div className="filters fee-filters">
        <Field label="Status"><select ref={statusFilter} value={status} onChange={event => changeStatus(event.target.value)}>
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
        : <FeeRegister reloadToken={registerVersion} filters={filters} onConfirm={setConfirmPayment} onOpenDetail={openDetail} />}
      {adding && <AddFee classList={classes} initialClass={classId}
        initialPeriod={fromPeriod || toPeriod || currentMonth} onClose={closeAdd} onSaved={() => saved('Fee record created')} />}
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
  </>
}

function TeacherPayments({ account, teacherPeriod, setTeacherPeriod }) {
  const currentMonth = localDate().slice(0, 7)
  return <>
      <div className="filters">
        <Field label="Billing period">
          <input type="month" min="2000-01" max="2200-12" value={teacherPeriod} onChange={e => setTeacherPeriod(e.target.value)} />
        </Field>
        <button type="button" className="secondary-button" onClick={() => setTeacherPeriod(currentMonth)}>Current month</button>
      </div>
      {teacherPeriod && <TeacherSummary key={teacherPeriod} period={teacherPeriod} account={account} />}
  </>
}

function FeeRegister({ filters, reloadToken, onConfirm, onOpenDetail }) {
  const isPhone = useIsPhone()
  const { data, error, busy, page, setPage, reload } = usePagedList('/fees/', filters, 20)
  useEffect(() => {
    if (reloadToken > 0) reload()
  }, [reloadToken, reload])
  const rows = data?.results || []
  if (error) return <ErrorNotice error={error} onRetry={reload} />
  if (busy && !data) return <EmptyState>Loading fee records…</EmptyState>
  function recordAction(fee) {
    return fee.status === 'Unpaid'
      ? <ActionLink onClick={() => onConfirm(fee)}>Mark paid</ActionLink>
      : <ActionLink onClick={() => onOpenDetail(fee)}>View record</ActionLink>
  }

  return <>
    <div className="section-title fee-total">
      <h2>Fee register</h2>
      <span>{data?.count || 0} {(data?.count || 0) === 1 ? 'record' : 'records'} · <strong>{money(data?.total_amount || 0)}</strong></span>
    </div>
    {rows.length === 0 ? <EmptyState>{data?.count ? 'No fees on this page.' : 'No fees match these filters. Add a fee record to get started.'}</EmptyState>
      : isPhone ? <div className="fee-record-list">
        {rows.map(fee => <MobileRecord key={fee.id} title={fee.student_name} subtitle={fee.class_name}
          badge={<StatusBadge status={fee.status} />}
          fields={[
            ['Billing period', billing(fee)],
            ['Due from', dueDate(fee)],
            ['Amount', money(fee.amount)],
            ['Paid date', fee.paid_date || 'Not paid yet'],
          ]} action={recordAction(fee)} />)}
      </div>
      : <Table headers={['Student', 'Class', 'Billing period', 'Due from', 'Amount (LKR)', 'Status', 'Paid date', 'Action']}>
      {rows.map(fee => <tr key={fee.id}>
        <td className="strong">{fee.student_name}</td><td>{fee.class_name}</td>
        <td>{billing(fee)}</td><td>{dueDate(fee)}</td><td className="strong">{amountLabel(fee.amount)}</td>
        <td><StatusBadge status={fee.status} /></td><td>{fee.paid_date || '—'}</td>
        <td>{recordAction(fee)}</td>
      </tr>)}
    </Table>}
    <PageControls page={page} count={data?.count || 0} busy={busy} onPageChange={setPage} />
  </>
}
