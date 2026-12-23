import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../api'
import { useLoad } from '../../hooks/useLoad'
import { billing, localDate, money } from '../../utils/formatters'
import { ErrorNotice, Field, Modal, StatusBadge } from '../../components/Common'
import { confirmFee, createCharge } from './feeApi'

function FeeDialog({ title, action, onSubmit, onSaved, onClose, children }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    if (saving || !onSubmit) return
    setSaving(true)
    setError('')
    try {
      await onSubmit()
    } catch (err) {
      setError(Object.values(err.payload || {}).flat().join(' ') || err.message)
      setSaving(false)
      return
    }
    onSaved()
  }

  return <Modal title={title} onClose={() => !saving && onClose()}>
    <form className="record-form fee-dialog" onSubmit={submit} onChange={() => setError('')}>
      <fieldset disabled={saving}>{children}</fieldset>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-footer">
        <div className="form-actions">
          <button type="button" className="secondary-button" disabled={saving} onClick={onClose}>Cancel</button>
          <button type="submit" className="primary-button compact" disabled={saving || !onSubmit}>
            {saving ? 'Saving…' : action}
          </button>
        </div>
      </div>
    </form>
  </Modal>
}

export function AddFee({ classList, initialClass, initialPeriod, onSaved, onClose }) {
  const classes = classList.data || []
  const { data: students, busy, error, run } = useLoad(api.students)
  const [studentId, setStudentId] = useState('')
  const [classId, setClassId] = useState('')
  const [amount, setAmount] = useState('')
  const [period, setPeriod] = useState(initialPeriod)
  const student = students?.find(row => row.id === Number(studentId))
  const enrolled = classes.filter(row => student?.classes.includes(row.id))
  const selected = enrolled.find(row => row.id === Number(classId))

  function chooseClass(course) {
    setClassId(course?.id ?? '')
    setAmount(course?.monthly_fee ?? '')
  }

  function chooseStudent(id) {
    setStudentId(id)
    const ids = students.find(row => row.id === Number(id))?.classes || []
    const preferred = ids.includes(Number(initialClass)) ? Number(initialClass) : ids[0]
    chooseClass(classes.find(row => row.id === preferred))
  }

  function create() {
    return createCharge(student, selected, period, amount)
  }

  return <FeeDialog title="Add fee record" action="Create record" onSubmit={selected ? create : null} onSaved={onSaved} onClose={onClose}>
    {busy || classList.busy ? <p>Loading students and classes…</p> :
      error ? <ErrorNotice error={error} onRetry={run} /> :
      classList.error ? <ErrorNotice error={classList.error} onRetry={classList.run} /> :
      !students?.length ? <p><Link to="/students">Register a student</Link> before adding a fee.</p> :
      <div className="form-grid">
        <Field label="Student" className="span-2">
          <select autoFocus required value={studentId} onChange={e => chooseStudent(e.target.value)}>
            <option value="">Select student</option>
            {students.map(row => <option key={row.id} value={row.id}>{row.full_name} · {row.student_id}</option>)}
          </select>
        </Field>
        {student && !enrolled.length ? <p className="field span-2">
          This student has no classes. <Link to="/students">Update enrollment</Link>
        </p> : <>
          <Field label="Enrolled class" className="span-2">
            <select required disabled={!student} value={classId} onChange={e => chooseClass(enrolled.find(row => row.id === Number(e.target.value)))}>
              <option value="">Select class</option>
              {enrolled.map(row => <option key={row.id} value={row.id}>{row.class_name} · {row.grade}</option>)}
            </select>
          </Field>
          <Field label="Billing period">
            <input type="month" min="2000-01" max="2200-12" required value={period} onChange={e => setPeriod(e.target.value)} />
          </Field>
          <Field label="Amount (LKR)">
            <input type="number" min="0" max="99999999.99" step="0.01" required disabled={!selected} value={amount} onChange={e => setAmount(e.target.value)} />
          </Field>
          <div>Initial status <StatusBadge status="Unpaid" /></div>
        </>}
      </div>}
  </FeeDialog>
}

export function ConfirmPayment({ fee, onSaved, onClose }) {
  const [date, setDate] = useState(localDate)
  const [winningDate, setWinningDate] = useState('')
  async function confirm() {
    const result = await confirmFee(fee.id, date)
    if (result.conflict) {
      setWinningDate(result.row.paid_date || '')
      throw { payload: { detail: `This fee was already paid on ${result.row.paid_date || 'another date'}.` } }
    }
    onSaved(result.row)
  }
  return <FeeDialog title="Confirm fee payment" action="Confirm payment" onSubmit={confirm} onSaved={() => {}} onClose={onClose}>
    <div className="detail-list">
      <p><span>Student</span><strong>{fee.student_name} · {fee.student_code}</strong></p>
      <p><span>Class</span><strong>{fee.class_name}</strong></p>
      <p><span>Billing period</span><strong>{billing(fee)}</strong></p>
      <p><span>Amount</span><strong>{money(fee.amount)}</strong></p>
    </div>
    <Field label="Payment date">
      <input autoFocus type="date" required value={date} onChange={e => setDate(e.target.value)} />
    </Field>
    {winningDate && <p className="form-error" role="status">Saved payment date: {winningDate}</p>}
  </FeeDialog>
}
