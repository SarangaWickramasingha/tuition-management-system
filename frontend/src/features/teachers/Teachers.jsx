import { useState } from 'react'
import { api } from '../../api'
import { ActionLink, EmptyState, ErrorNotice, PageHeading, SectionTitle } from '../../components/Common'
import { RecordForm } from '../../components/RecordForm'
import { useLoad } from '../../hooks/useLoad'

function initials(name = '') {
  return name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join('') || '?'
}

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
      ? <div className="teacher-directory">
        {rows.map(row => <article className="teacher-card" key={row.id}>
          <div className="teacher-card-top">
            <span className="teacher-initials" aria-hidden="true">{initials(row.name)}</span>
            <span className="teacher-subject" title={row.subject}>{row.subject}</span>
          </div>
          <h3 className="teacher-name" title={row.name}>{row.name}</h3>
          <p className="teacher-meta"><span className="teacher-meta-label">Email</span><span>{row.email}</span></p>
          <p className="teacher-meta"><span className="teacher-meta-label">Phone</span><span>{row.phone}</span></p>
          <p className="teacher-meta"><span className="teacher-meta-label">Joined</span><span>{row.joined_date}</span></p>
          <div className="teacher-card-footer">
            <span className="teacher-count">{row.class_count ?? 0} {(row.class_count ?? 0) === 1 ? 'assigned class' : 'assigned classes'}</span>
            <ActionLink onClick={() => setEditing(row)}>Edit teacher</ActionLink>
          </div>
        </article>)}
      </div>
      : <EmptyState />}
    {editing !== null && <RecordForm title={editing.id ? 'Edit teacher' : 'Add teacher'} initial={editing} fields={fields} onSave={save} onDelete={editing.id ? remove : null} onClose={() => setEditing(null)} />}
  </>
}
