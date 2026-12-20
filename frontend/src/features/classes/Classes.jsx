import { useState } from 'react'
import { api } from '../../api'
import { ActionLink, EmptyState, ErrorNotice, Field, PageHeading, SectionTitle, Table } from '../../components/Common'
import { RecordForm } from '../../components/RecordForm'
import { useLoad } from '../../hooks/useLoad'

const weekDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export default function Classes({ notify, reload }) {
  const { data: rows, error, busy, run } = useLoad(api.classes)
  const { data: teachers } = useLoad(api.teachers)
  const [grade, setGrade] = useState('All')
  const [day, setDay] = useState('All')
  const [editing, setEditing] = useState(null)
  const gradeOptions = [...Array.from({ length: 13 }, (_, index) => `Grade ${index + 1}`), ...new Set((rows || []).map(row => row.grade).filter(value => !/^Grade (?:[1-9]|1[0-3])$/.test(value)))]
  const shown = (rows || []).filter(row => (grade === 'All' || row.grade === grade) && (day === 'All' || row.day_of_week === day))
  const fields = [
    { name: 'class_name', label: 'Class name', required: true, minLength: 2, maxLength: 100 },
    { name: 'grade', label: 'Grade', required: true, minLength: 1, maxLength: 50, options: gradeOptions, type: 'select' },
    { name: 'teacher', label: 'Teacher', type: 'select', number: true, required: true, options: (teachers || []).map(teacher => ({ value: teacher.id, label: teacher.name })) },
    { name: 'day_of_week', label: 'Day', type: 'select', required: true, options: weekDays },
    { name: 'time', label: 'Start time', type: 'time', required: true },
    { name: 'end_time', label: 'End time', type: 'time', required: false },
    { name: 'monthly_fee', label: 'Monthly fee (LKR)', type: 'number', number: true, required: true, min: 0, step: '0.01' },
  ]

  async function save(values) {
    await api.save('classes', editing?.id, values)
    notify(editing ? 'Class updated' : 'Class added')
    reload()
    run()
  }

  async function remove() {
    await api.remove('classes', editing.id)
    notify('Class deleted')
    reload()
    run()
  }

  return <>
    <PageHeading title="Classes" description="Manage the teaching schedule and monthly fees." action="Add class" onAction={() => setEditing({})} />
    <div className="filters">
      <Field label="Grade"><select value={grade} onChange={event => setGrade(event.target.value)}><option>All</option>{gradeOptions.map(option => <option key={option}>{option}</option>)}</select></Field>
      <Field label="Day"><select value={day} onChange={event => setDay(event.target.value)}><option>All</option>{weekDays.map(option => <option key={option}>{option}</option>)}</select></Field>
    </div>
    <SectionTitle title="Class schedule" count={shown.length} />
    <ErrorNotice error={error} onRetry={run} />
    {busy ? <EmptyState>Loading classes…</EmptyState> : shown.length
      ? <Table headers={['Class', 'Grade', 'Teacher', 'Day', 'Start time', 'End time', 'Monthly fee', 'Created date', 'Action']}>{shown.map(row => <tr key={row.id}><td className="strong">{row.class_name}</td><td>{row.grade}</td><td>{row.teacher_name}</td><td>{row.day_of_week}</td><td>{row.time?.slice(0, 5)}</td><td>{row.end_time?.slice(0, 5) || '—'}</td><td>{Number(row.monthly_fee).toLocaleString()}</td><td>{row.created_at}</td><td><ActionLink onClick={() => setEditing(row)}>Edit class</ActionLink></td></tr>)}</Table>
      : <EmptyState />}
    {editing !== null && <RecordForm title={editing.id ? 'Edit class' : 'Add class'} initial={editing} fields={fields} onSave={save} onDelete={editing.id ? remove : null} onClose={() => setEditing(null)} />}
  </>
}
