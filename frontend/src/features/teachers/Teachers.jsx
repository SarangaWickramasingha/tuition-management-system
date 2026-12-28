import { useState } from 'react'
import { api, request } from '../../api'
import {
  ActionLink,
  EmptyState,
  ErrorNotice,
  Field,
  Modal,
  PageHeading,
  SectionTitle,
} from '../../components/Common'
import { RecordForm } from '../../components/RecordForm'
import PageControls from '../../components/PageControls'
import { useLoad } from '../../hooks/useLoad'
import { usePagedList } from '../../hooks/usePagedList'

function initials(name = '') {
  return name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join('') || '?'
}

export default function Teachers({ notify, reload }) {
  const { data, error, busy, page, setPage, reload: reloadPage } = usePagedList('/teachers/', {}, 20)
  const rows = data?.results || []
  const total = data?.count ?? rows.length
  const { data: options } = useLoad(api.teachers)
  const [editing, setEditing] = useState(null)
  const [conflict, setConflict] = useState(null)
  const [reassigning, setReassigning] = useState(null)
  const [target, setTarget] = useState('')
  const [reassignError, setReassignError] = useState('')
  const [savingReassign, setSavingReassign] = useState(false)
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
    reloadPage()
  }

  async function remove() {
    try {
      await api.remove('teachers', editing.id)
      notify('Teacher deleted')
      setConflict(null)
      reload()
      reloadPage()
    } catch (deleteError) {
      if (deleteError.status === 409) {
        setConflict({ teacher: editing, message: deleteError.message })
        setEditing(null)
        return
      }
      throw deleteError
    }
  }

  function openReassign() {
    setTarget('')
    setReassignError('')
    setReassigning(conflict.teacher)
  }

  async function submitReassign(event) {
    event.preventDefault()
    setSavingReassign(true)
    setReassignError('')
    try {
      const result = await request(`/teachers/${reassigning.id}/reassign-classes/`, {
        method: 'POST',
        body: JSON.stringify({ teacher: Number(target) }),
      })
      notify(`${result.reassigned} ${result.reassigned === 1 ? 'class' : 'classes'} reassigned to ${result.teacher_name}`)
      setReassigning(null)
      setConflict(null)
      reload()
      reloadPage()
    } catch (saveError) {
      setReassignError(saveError.message)
    } finally {
      setSavingReassign(false)
    }
  }

  return <>
    <PageHeading title="Teachers" description="Manage instructor profiles and contact details." action="Add teacher" onAction={() => setEditing({})} />
    <SectionTitle title="Teacher directory" count={total} />
    <ErrorNotice error={error} onRetry={reloadPage} />
    {conflict && <div className="error-notice" role="alert">
      <span>{conflict.message} <ActionLink onClick={openReassign}>Reassign classes</ActionLink></span>
      <button type="button" onClick={() => setConflict(null)}>Dismiss</button>
    </div>}
    {busy ? <EmptyState>Loading teachers…</EmptyState> : rows.length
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
    <PageControls page={page} count={total} busy={busy} onPageChange={setPage} />
    {editing !== null && <RecordForm title={editing.id ? 'Edit teacher' : 'Add teacher'} initial={editing} fields={fields} onSave={save} onDelete={editing.id ? remove : null} onClose={() => setEditing(null)} />}
    {reassigning && <Modal title={`Reassign ${reassigning.name}'s classes`} onClose={() => !savingReassign && setReassigning(null)}>
      <form className="record-form" onSubmit={submitReassign}>
        <p>{conflict?.message}</p>
        <Field label="Move all classes to">
          <select required value={target} onChange={event => { setTarget(event.target.value); setReassignError('') }}>
            <option value="">Select teacher</option>
            {(options || []).filter(row => row.id !== reassigning.id).map(row => <option key={row.id} value={row.id}>{row.name} — {row.subject}</option>)}
          </select>
        </Field>
        {reassignError && <p className="form-error">{reassignError}</p>}
        <div className="form-actions">
          <button type="button" className="secondary-button" disabled={savingReassign} onClick={() => setReassigning(null)}>Cancel</button>
          <button className="primary-button" disabled={savingReassign || !target}>{savingReassign ? 'Reassigning…' : 'Reassign classes'}</button>
        </div>
      </form>
    </Modal>}
  </>
}
