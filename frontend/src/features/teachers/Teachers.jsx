import { useState } from 'react'
import { api } from '../../api'
import { ActionLink, EmptyState, ErrorNotice, PageHeading, SectionTitle, Table } from '../../components/Common'
import { RecordForm } from '../../components/RecordForm'
import { useLoad } from '../../hooks/useLoad'

export default function Teachers({ notify, reload }) {
  const { data: rows, error, busy, run } = useLoad(api.teachers)
  const [editing, setEditing] = useState(null)
  const fields = [
    { name: 'name', label: 'Teacher name', required: true, minLength: 2, maxLength: 100, pattern: /^[\p{L}\p{M}\s.'’-]+$/u, patternMessage: 'Use letters, spaces, and basic punctuation only.' },
    { name: 'subject', label: 'Subject', required: true, minLength: 2, maxLength: 100 },
    { name: 'email', label: 'Email', type: 'email', required: true, maxLength: 254 },
    { name: 'phone', label: 'Phone', type: 'tel', required: true, maxLength: 20 },
  ]

  async function save(values) {
    await api.save('teachers', editing?.id, { name: values.name, subject: values.subject, email: values.email, phone: values.phone })
    notify(editing ? 'Teacher updated' : 'Teacher added')
    reload()
    run()
  }

  async function remove() {
    await api.remove('teachers', editing.id)
    notify('Teacher deleted')
    reload()
    run()
  }

  return <>
    <PageHeading title="Teachers" description="Manage instructor profiles and contact details." action="Add teacher" onAction={() => setEditing({})} />
    <SectionTitle title="Teacher directory" count={rows?.length || 0} />
    <ErrorNotice error={error} onRetry={run} />
    {busy ? <EmptyState>Loading teachers…</EmptyState> : rows?.length
      ? <Table headers={['Teacher', 'Subject', 'Email', 'Phone', 'Joined date', 'Action']}>{rows.map(row => <tr key={row.id}><td className="strong">{row.name}</td><td>{row.subject}</td><td>{row.email}</td><td>{row.phone}</td><td>{row.joined_date}</td><td><ActionLink onClick={() => setEditing(row)}>Edit teacher</ActionLink></td></tr>)}</Table>
      : <EmptyState />}
    {editing !== null && <RecordForm title={editing.id ? 'Edit teacher' : 'Add teacher'} initial={editing} fields={fields} onSave={save} onDelete={editing.id ? remove : null} onClose={() => setEditing(null)} />}
  </>
}
