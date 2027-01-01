import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../api'
import { ActionLink, EmptyState, ErrorNotice, Field, PageHeading, SectionTitle } from '../../components/Common'
import { RecordForm } from '../../components/RecordForm'
import PageControls from '../../components/PageControls'
import { useLoad } from '../../hooks/useLoad'
import { usePagedList } from '../../hooks/usePagedList'

const weekDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export default function Classes({ notify, reload }) {
  const [grade, setGrade] = useState('All')
  const [day, setDay] = useState('All')
  const [editing, setEditing] = useState(null)
  const { data, error, busy, page, setPage, reload: reloadPage } = usePagedList('/classes/', { grade, day }, 20)
  const rows = data?.results || []
  const total = data?.count ?? rows.length
  const { data: teachers } = useLoad(api.teachers)
  const gradeOptions = [...Array.from({ length: 13 }, (_, index) => `Grade ${index + 1}`), ...new Set(rows.map(row => row.grade).filter(value => !/^Grade (?:[1-9]|1[0-3])$/.test(value)))]
  const groups = weekDays.map(name => ({ day: name, rows: rows.filter(row => row.day_of_week === name).sort((a, b) => (a.time || '').localeCompare(b.time || '')) })).filter(group => group.rows.length)
  const fields = [
    { name: 'class_name', label: 'Class name', required: true, minLength: 2, maxLength: 100 },
    { name: 'grade', label: 'Grade', required: true, minLength: 1, maxLength: 50, options: gradeOptions, type: 'select' },
    { name: 'teacher', label: 'Teacher', type: 'select', number: true, required: true, options: (teachers || []).map(teacher => ({ value: teacher.id, label: teacher.name })) },
    { name: 'day_of_week', label: 'Day', type: 'select', required: true, options: weekDays },
    { name: 'time', label: 'Start time', type: 'time', required: true },
    { name: 'end_time', label: 'End time', type: 'time', required: false },
    { name: 'monthly_fee', label: 'Monthly fee (LKR)', type: 'number', number: true, required: true, min: 0, step: '0.01' },
  ]

  function openEditor(row = {}) {
    setEditing({
      ...row,
      time: row.time?.slice(0, 5) || '',
      end_time: row.end_time?.slice(0, 5) || '',
    })
  }

  async function save(values) {
    await api.save('classes', editing?.id, values)
    notify(editing ? 'Class updated' : 'Class added')
    reload()
    reloadPage()
  }

  async function remove() {
    await api.remove('classes', editing.id)
    notify('Class deleted')
    reload()
    reloadPage()
  }

  return <>
    <PageHeading title="Classes" description="Manage the teaching schedule and monthly fees." action="Add class" onAction={() => openEditor()} />
    {!busy && teachers?.length === 0 && <div className="error-notice">No teachers yet. <Link to="/teachers">Add teacher</Link> before scheduling a class.</div>}
    <div className="filters">
      <Field label="Grade"><select value={grade} onChange={event => setGrade(event.target.value)}><option>All</option>{gradeOptions.map(option => <option key={option}>{option}</option>)}</select></Field>
      <Field label="Day"><select value={day} onChange={event => setDay(event.target.value)}><option>All</option>{weekDays.map(option => <option key={option}>{option}</option>)}</select></Field>
    </div>
    <SectionTitle title="Class schedule" count={total} />
    <ErrorNotice error={error} onRetry={reloadPage} />
    {busy ? <EmptyState>Loading classes…</EmptyState> : groups.length
      ? <div className="class-groups">
        {groups.map(group => <section className="class-day-group" key={group.day}>
          <h3 className="class-day-heading">{group.day}</h3>
          <div className="class-day-rows">
            {group.rows.map(row => <article className="class-row" key={row.id}>
              <div className="class-time">{row.time?.slice(0, 5)}{row.end_time ? `–${row.end_time.slice(0, 5)}` : ''}</div>
              <div className="class-main">
                <div className="class-name-row"><strong className="class-name">{row.class_name}</strong><span className="class-grade">{row.grade}</span></div>
                <div className="class-meta"><span>{row.teacher_name}</span><span>LKR {Number(row.monthly_fee).toLocaleString()}</span></div>
              </div>
              <ActionLink onClick={() => openEditor(row)}>Edit class</ActionLink>
            </article>)}
          </div>
        </section>)}
      </div>
      : <EmptyState>{grade !== 'All' || day !== 'All' ? 'No classes match these filters.' : 'No classes yet.'}</EmptyState>}
    <PageControls page={page} count={total} busy={busy} onPageChange={setPage} />
    {editing !== null && <RecordForm title={editing.id ? 'Edit class' : 'Add class'} initial={editing} fields={fields} onSave={save} onDelete={editing.id ? remove : null} onClose={() => setEditing(null)} />}
  </>
}
