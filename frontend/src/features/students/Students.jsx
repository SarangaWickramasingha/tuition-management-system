import { useState } from 'react'
import { api } from '../../api'
import { ActionLink, EmptyState, ErrorNotice, Field, PageHeading, SectionTitle, Table } from '../../components/Common'
import { RecordForm } from '../../components/RecordForm'
import { useLoad } from '../../hooks/useLoad'

export default function Students({ notify, reload }) {
  const { data: rows, error, busy, run } = useLoad(api.students)
  const { data: classes } = useLoad(api.classes)
  const [search, setSearch] = useState('')
  const [grade, setGrade] = useState('All')
  const [editing, setEditing] = useState(null)
  const gradeOptions = [...Array.from({ length: 13 }, (_, index) => `Grade ${index + 1}`), ...new Set((rows || []).map(row => row.grade).filter(value => !/^Grade (?:[1-9]|1[0-3])$/.test(value)))]
  const filtered = (rows || []).filter(student => (grade === 'All' || student.grade === grade) && (!search || `${student.full_name} ${student.student_id}`.toLowerCase().includes(search.toLowerCase())))
  const fields = [
    { name: 'student_id', label: 'Student ID', required: true, minLength: 2, maxLength: 20, pattern: /^[A-Za-z0-9_-]+$/, patternMessage: 'Use letters, numbers, hyphens, or underscores only.' },
    { name: 'full_name', label: 'Full name', required: true, minLength: 2, maxLength: 120 },
    { name: 'grade', label: 'Grade', required: true, minLength: 1, maxLength: 50, type: 'select', options: gradeOptions },
    { name: 'parent_phone', label: 'Guardian phone', type: 'tel', required: true, maxLength: 20 },
    { name: 'address', label: 'Address', required: false, maxLength: 255, wide: true },
    { name: 'classes', label: 'Enrolled classes (same grade)', type: 'select', multiple: true, options: values => (classes || []).filter(item => item.grade === values.grade || (editing?.classes || []).includes(item.id)).map(item => ({ value: item.id, label: `${item.class_name} · ${item.grade}` })), required: false, wide: true },
  ]

  async function save(values) {
    await api.save('students', editing?.id, { student_id: values.student_id, full_name: values.full_name, grade: values.grade, parent_phone: values.parent_phone, address: values.address, classes: values.classes || [] })
    notify(editing ? 'Student updated' : 'Student registered')
    reload()
    run()
  }

  async function remove() {
    await api.remove('students', editing.id)
    notify('Student deleted')
    reload()
    run()
  }

  return <>
    <PageHeading title="Students" description="Find a student and manage their class enrollments." action="Register student" onAction={() => setEditing({})} />
    <div className="filters student-filters">
      <Field label="Search by name or ID"><input placeholder="Search students" value={search} onChange={event => setSearch(event.target.value)} /></Field>
      <Field label="Grade"><select value={grade} onChange={event => setGrade(event.target.value)}><option>All</option>{gradeOptions.map(option => <option key={option}>{option}</option>)}</select></Field>
    </div>
    <SectionTitle title="Student directory" count={filtered.length} />
    <ErrorNotice error={error} onRetry={run} />
    {busy ? <EmptyState>Loading students…</EmptyState> : filtered.length
      ? <Table headers={['Student', 'Student ID', 'Grade', 'Guardian phone', 'Address', 'Registration date', 'Enrolled classes', 'Action']}>{filtered.map(row => <tr key={row.id}><td className="strong">{row.full_name}</td><td>{row.student_id}</td><td>{row.grade}</td><td>{row.parent_phone}</td><td>{row.address}</td><td>{row.joined_date}</td><td>{(row.class_names || []).join(', ') || '—'}</td><td><ActionLink onClick={() => setEditing({ ...row, classes: row.classes || [] })}>Edit student</ActionLink></td></tr>)}</Table>
      : <EmptyState>No students match your search.</EmptyState>}
    {editing !== null && <RecordForm title={editing.id ? 'Edit student' : 'Register student'} initial={editing} fields={fields} onSave={save} onDelete={editing.id ? remove : null} onClose={() => setEditing(null)} />}
  </>
}
