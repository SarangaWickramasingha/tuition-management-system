import { useEffect, useRef, useState } from 'react'
import { api } from '../../api'
import {
  ActionLink,
  EmptyState,
  ErrorNotice,
  Field,
  PageHeading,
  SectionTitle,
  Table,
} from '../../components/Common'
import { ConfirmDialog, Dialog } from '../../components/Dialog'
import { MobileRecord } from '../../components/MobileRecord'
import PageControls from '../../components/PageControls'
import { useLoad } from '../../hooks/useLoad'
import { usePagedList } from '../../hooks/usePagedList'
import FeeHistory from './FeeHistory'
import {
  buildStudentPatch,
  createStudent,
  deleteStudent,
  normalizeClassIds,
  patchStudent,
} from './studentApi'
import './students.css'

const PHONE_MEDIA_QUERY = '(max-width: 767px)'

function useIsPhone() {
  const [isPhone, setIsPhone] = useState(() => (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(PHONE_MEDIA_QUERY).matches
      : false
  ))

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined
    const media = window.matchMedia(PHONE_MEDIA_QUERY)
    const update = event => setIsPhone(event.matches)
    setIsPhone(media.matches)
    media.addEventListener?.('change', update)
    return () => media.removeEventListener?.('change', update)
  }, [])

  return isPhone
}

const phonePattern = /^\+?[0-9][0-9\s-]*$/
const studentIdPattern = /^[A-Za-z0-9_-]+$/
const fieldNames = new Set(['student_id', 'full_name', 'grade', 'parent_phone', 'address', 'classes'])

function parseServerErrors(error) {
  const fieldErrors = {}
  let formError = ''
  try {
    const payload = error?.payload || JSON.parse(error?.message || '{}')
    const parsed = payload?.detail ? { non_field_errors: payload.detail } : (payload || {})
    Object.entries(parsed).forEach(([key, value]) => {
      const message = Array.isArray(value)
        ? value.map(item => (typeof item === 'string' ? item : item?.message || String(item))).join(' ')
        : String(value)
      if (fieldNames.has(key)) fieldErrors[key] = message
      else formError += `${formError ? ' ' : ''}${message}`
    })
  } catch {
    formError = error?.message || 'Unable to save student.'
  }
  return { fieldErrors, formError }
}

function validateStudentForm(values, incompatible) {
  const next = {}
  const studentId = (values.student_id || '').trim()
  const fullName = (values.full_name || '').trim()
  const grade = (values.grade || '').trim()
  const parentPhone = (values.parent_phone || '').trim()
  const address = (values.address || '').trim()

  if (!studentId) next.student_id = 'Student ID is required.'
  else if (studentId.length < 2) next.student_id = 'Student ID must be at least 2 characters.'
  else if (studentId.length > 20) next.student_id = 'Student ID cannot exceed 20 characters.'
  else if (!studentIdPattern.test(studentId)) next.student_id = 'Use letters, numbers, hyphens, or underscores only.'

  if (!fullName) next.full_name = 'Full name is required.'
  else if (fullName.length < 2) next.full_name = 'Full name must be at least 2 characters.'
  else if (fullName.length > 120) next.full_name = 'Full name cannot exceed 120 characters.'

  if (!grade) next.grade = 'Grade is required.'

  const digits = parentPhone.replace(/\D/g, '')
  if (!parentPhone) next.parent_phone = 'Guardian phone is required.'
  else if (parentPhone.length > 20) next.parent_phone = 'Guardian phone cannot exceed 20 characters.'
  else if (!phonePattern.test(parentPhone) || digits.length < 9 || digits.length > 15) {
    next.parent_phone = 'Enter a phone number with 9–15 digits.'
  }

  if (address.length > 255) next.address = 'Address cannot exceed 255 characters.'
  if (incompatible.length) next.classes = 'Resolve classes outside this grade.'

  return next
}

function StudentForm({
  initial,
  classes,
  gradeOptions,
  fallbackFocus,
  onSaved,
  onDeleted,
  onViewHistory,
  onClose,
}) {
  const editing = Boolean(initial?.id)
  const [values, setValues] = useState(() => ({
    student_id: initial?.student_id || '',
    full_name: initial?.full_name || '',
    grade: initial?.grade || '',
    parent_phone: initial?.parent_phone || '',
    address: initial?.address || '',
  }))
  const [selectedIds, setSelectedIds] = useState(() => normalizeClassIds(initial?.classes))
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirm, setConfirm] = useState('')

  const classById = new Map((classes || []).map(item => [Number(item.id), item]))
  const selectedSet = new Set(selectedIds)
  const eligibleClasses = (classes || []).filter(item => values.grade && item.grade === values.grade)
  const incompatibleClasses = selectedIds
    .map(id => classById.get(id))
    .filter(item => item && values.grade && item.grade !== values.grade)
  const extraSelectedIds = selectedIds.filter(id => !classById.has(id))

  function updateField(key, value) {
    setValues(current => ({ ...current, [key]: value }))
    setErrors(current => ({ ...current, [key]: '', ...(key === 'grade' ? { classes: '' } : {}) }))
    setFormError('')
  }

  function toggleClass(classId) {
    const id = Number(classId)
    setSelectedIds(current => (current.includes(id) ? current.filter(item => item !== id) : [...current, id]))
    setErrors(current => ({ ...current, classes: '' }))
    setFormError('')
  }

  function removeIncompatible() {
    const badIds = new Set(incompatibleClasses.map(item => Number(item.id)))
    setSelectedIds(current => current.filter(id => !badIds.has(id)))
    setErrors(current => ({ ...current, classes: '' }))
    setFormError('')
  }

  function submit(event) {
    event.preventDefault()
    setFormError('')
    const nextErrors = validateStudentForm(values, incompatibleClasses)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length === 0) setConfirm('save')
  }

  async function confirmSave() {
    setSaving(true)
    try {
      if (editing) {
        const patch = buildStudentPatch(initial, values, selectedIds)
        await patchStudent(initial.id, patch)
      } else {
        await createStudent(values, selectedIds)
      }
      onSaved(editing)
      onClose()
    } catch (saveError) {
      const mapped = parseServerErrors(saveError)
      setErrors(mapped.fieldErrors)
      setFormError(mapped.formError)
      setConfirm('')
    } finally {
      setSaving(false)
    }
  }

  async function confirmDelete() {
    setSaving(true)
    try {
      await deleteStudent(initial.id)
      onDeleted(initial.id)
      onClose()
    } catch (deleteError) {
      const mapped = parseServerErrors(deleteError)
      setErrors(mapped.fieldErrors)
      setFormError(mapped.formError)
      setConfirm('')
    } finally {
      setSaving(false)
    }
  }

  const displayName = values.full_name.trim() || initial?.full_name || 'this student'
  const confirmMessage = confirm === 'delete'
    ? `Are you sure you want to delete ${displayName}? This action cannot be undone.`
    : editing
      ? `Are you sure you want to save changes to ${displayName}?`
      : `Are you sure you want to register ${displayName}?`

  return <>
    <Dialog
      title={editing ? 'Edit student' : 'Register student'}
      onClose={onClose}
      busy={saving}
      fallbackFocus={fallbackFocus}
    >
      <form onSubmit={submit} className="record-form" noValidate>
        <div className="form-grid">
          <Field label="Student ID">
            <input
              required
              aria-invalid={Boolean(errors.student_id)}
              maxLength={20}
              value={values.student_id}
              onChange={event => updateField('student_id', event.target.value)}
            />
            {errors.student_id && <small className="field-error" role="alert">{errors.student_id}</small>}
          </Field>

          <Field label="Full name">
            <input
              required
              aria-invalid={Boolean(errors.full_name)}
              maxLength={120}
              value={values.full_name}
              onChange={event => updateField('full_name', event.target.value)}
            />
            {errors.full_name && <small className="field-error" role="alert">{errors.full_name}</small>}
          </Field>

          <Field label="Grade">
            <select
              required
              aria-invalid={Boolean(errors.grade)}
              value={values.grade}
              onChange={event => updateField('grade', event.target.value)}
            >
              <option value="">Select grade</option>
              {gradeOptions.map(option => <option key={option} value={option}>{option}</option>)}
            </select>
            {errors.grade && <small className="field-error" role="alert">{errors.grade}</small>}
          </Field>

          <Field label="Guardian phone">
            <input
              required
              type="tel"
              aria-invalid={Boolean(errors.parent_phone)}
              maxLength={20}
              value={values.parent_phone}
              onChange={event => updateField('parent_phone', event.target.value)}
            />
            {errors.parent_phone && <small className="field-error" role="alert">{errors.parent_phone}</small>}
          </Field>

          <Field label="Address" className="span-2">
            <input
              maxLength={255}
              value={values.address}
              onChange={event => updateField('address', event.target.value)}
            />
            {errors.address && <small className="field-error" role="alert">{errors.address}</small>}
          </Field>

          {editing && initial.joined_date && (
            <div className="field span-2">
              <span>Registration date</span>
              <div className="student-join-date">{initial.joined_date}</div>
            </div>
          )}

          <fieldset className="field span-2 student-enrollment-fieldset">
            <legend>Enrolled classes (same grade)</legend>

            {incompatibleClasses.length > 0 && (
              <div className="form-error student-enrollment-conflict" role="alert">
                <div>
                  Incompatible classes for {values.grade}:{' '}
                  {incompatibleClasses.map(item => `${item.class_name} (${item.grade})`).join(', ')}.
                  {' '}Uncheck or remove them before saving.
                </div>
                <button
                  type="button"
                  className="text-action student-enrollment-conflict-action"
                  onClick={removeIncompatible}
                >
                  Remove incompatible classes
                </button>
              </div>
            )}

            <div className="student-enrollment-list">
              {incompatibleClasses.map(item => (
                <label key={item.id} className="student-enrollment-option is-incompatible">
                  <input
                    type="checkbox"
                    checked={selectedSet.has(Number(item.id))}
                    onChange={() => toggleClass(item.id)}
                  />
                  <span>{item.class_name} · {item.grade} (outside {values.grade})</span>
                </label>
              ))}

              {eligibleClasses.map(item => (
                <label key={item.id} className="student-enrollment-option">
                  <input
                    type="checkbox"
                    checked={selectedSet.has(Number(item.id))}
                    onChange={() => toggleClass(item.id)}
                  />
                  <span>{item.class_name} · {item.grade}</span>
                </label>
              ))}

              {extraSelectedIds.map(id => (
                <label key={`extra-${id}`} className="student-enrollment-option">
                  <input
                    type="checkbox"
                    checked
                    onChange={() => toggleClass(id)}
                  />
                  <span>Class #{id}</span>
                </label>
              ))}

              {!values.grade && (
                <p className="student-enrollment-empty">
                  Choose a grade to view eligible classes. You can also register without classes.
                </p>
              )}

              {values.grade && eligibleClasses.length === 0 && incompatibleClasses.length === 0 && extraSelectedIds.length === 0 && (
                <p className="student-enrollment-empty">
                  No classes scheduled for {values.grade} yet. You can save without classes.
                </p>
              )}
            </div>

            {errors.classes && <small className="field-error" role="alert">{errors.classes}</small>}
          </fieldset>
        </div>

        {formError && <p className="form-error" role="alert">{formError}</p>}

        <div className="form-footer">
          <div className="student-form-secondary-actions">
            {editing && (
              <button type="button" className="danger-link" disabled={saving} onClick={() => setConfirm('delete')}>
                Delete
              </button>
            )}
            {editing && onViewHistory && (
              <button
                type="button"
                className="text-action"
                disabled={saving}
                onClick={() => onViewHistory(initial)}
              >
                Fee history
              </button>
            )}
          </div>
          <div className="form-actions">
            <button type="button" className="secondary-button" disabled={saving} onClick={onClose}>Cancel</button>
            <button type="submit" className="primary-button compact" disabled={saving}>
              {editing ? 'Save changes' : 'Continue'}
            </button>
          </div>
        </div>
      </form>
    </Dialog>

    {confirm && (
      <ConfirmDialog
        title={confirm === 'delete' ? 'Confirm deletion' : 'Confirm changes'}
        message={confirmMessage}
        confirmLabel={confirm === 'delete' ? 'Delete record' : editing ? 'Save changes' : 'Confirm and save'}
        danger={confirm === 'delete'}
        busy={saving}
        fallbackFocus={fallbackFocus}
        onConfirm={confirm === 'delete' ? confirmDelete : confirmSave}
        onCancel={() => setConfirm('')}
      />
    )}
  </>
}

export default function Students({ notify, reload }) {
  const isPhone = useIsPhone()
  const directoryHeadingRef = useRef(null)
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [grade, setGrade] = useState('All')
  const [editing, setEditing] = useState(null)
  const [historyStudent, setHistoryStudent] = useState(null)
  const [deletedIds, setDeletedIds] = useState([])

  useEffect(() => {
    const trimmed = search.trim()
    if (!trimmed) {
      setDebouncedSearch('')
      return undefined
    }
    const timer = setTimeout(() => setDebouncedSearch(trimmed), 200)
    return () => clearTimeout(timer)
  }, [search])

  const {
    data,
    error,
    busy,
    page,
    setPage,
    reload: reloadStudents,
  } = usePagedList('/students/', { search: debouncedSearch, grade }, 20)
  const { data: classes } = useLoad(api.classes)

  useEffect(() => {
    if (data && deletedIds.length) {
      const present = new Set((data.results || []).map(row => row.id))
      setDeletedIds(current => {
        const next = current.filter(id => present.has(id))
        return next.length === current.length ? current : next
      })
    }
  }, [data, deletedIds.length])

  const rows = (data?.results ?? []).filter(row => !deletedIds.includes(row.id))
  const totalCount = data ? Math.max(0, (data.count ?? 0) - deletedIds.filter(id => (data.results ?? []).some(row => row.id === id)).length) : undefined
  const gradeOptions = [
    ...Array.from({ length: 13 }, (_, index) => `Grade ${index + 1}`),
    ...new Set(rows.map(row => row.grade).filter(value => !/^Grade (?:[1-9]|1[0-3])$/.test(value))),
  ]
  const hasFilters = Boolean(search.trim()) || grade !== 'All'

  function handleSaved(wasEditing) {
    notify(wasEditing ? 'Student updated' : 'Student registered')
    reload?.()
    reloadStudents()
  }

  function handleDeleted(deletedId) {
    if (deletedId !== undefined) {
      setDeletedIds(current => (current.includes(deletedId) ? current : [...current, deletedId]))
    }
    notify('Student deleted')
    reload?.()
    reloadStudents()
  }

  function clearFilters() {
    setSearch('')
    setDebouncedSearch('')
    setGrade('All')
  }

  return <>
    <PageHeading
      title="Students"
      description="Find a student and manage their class enrollments."
      action="Register student"
      onAction={() => setEditing({})}
    />

    <div className="filters student-filters">
      <Field label="Search by name or ID">
        <input
          placeholder="Search students"
          value={search}
          onChange={event => setSearch(event.target.value)}
        />
      </Field>
      <Field label="Grade">
        <select value={grade} onChange={event => setGrade(event.target.value)}>
          <option value="All">All</option>
          {gradeOptions.map(option => <option key={option} value={option}>{option}</option>)}
        </select>
      </Field>
    </div>

    <SectionTitle
      title="Student directory"
      count={data ? totalCount : undefined}
      headingRef={directoryHeadingRef}
    />
    <ErrorNotice error={error ? (error.message || 'Unable to load students.') : ''} onRetry={reloadStudents} />

    {busy && !rows.length ? (
      <EmptyState>Loading students…</EmptyState>
    ) : error && !data ? null : rows.length ? (
      <>
        {isPhone ? (
          <div className="students-mobile-list" aria-label="Student records">
            {rows.map(row => (
              <MobileRecord
                key={row.id}
                title={row.full_name}
                subtitle={row.student_id}
                fields={[
                  { label: 'Grade', value: row.grade },
                  { label: 'Guardian phone', value: row.parent_phone },
                  { label: 'Address', value: row.address || '—' },
                  { label: 'Registration date', value: row.joined_date || '—' },
                  { label: 'Enrolled classes', value: (row.class_names || []).join(', ') || '—' },
                ]}
                action={
                  <div className="student-mobile-actions student-row-actions">
                    <ActionLink onClick={() => setEditing({ ...row, classes: row.classes || [] })}>
                      Edit student
                    </ActionLink>
                    <ActionLink onClick={() => setHistoryStudent(row)}>
                      Fee history
                    </ActionLink>
                  </div>
                }
              />
            ))}
          </div>
        ) : (
          <Table headers={['Student', 'Grade', 'Guardian phone', 'Address', 'Registration date', 'Enrolled classes', 'Action']}>
            {rows.map(row => (
              <tr key={row.id}>
                <td>
                  <span className="student-name">{row.full_name}</span>
                  <span className="student-code">{row.student_id}</span>
                </td>
                <td>{row.grade}</td>
                <td>{row.parent_phone}</td>
                <td>{row.address || '—'}</td>
                <td>{row.joined_date || '—'}</td>
                <td>{(row.class_names || []).join(', ') || '—'}</td>
                <td>
                  <div className="student-row-actions">
                    <ActionLink onClick={() => setEditing({ ...row, classes: row.classes || [] })}>
                      Edit student
                    </ActionLink>
                    <ActionLink onClick={() => setHistoryStudent(row)}>
                      Fee history
                    </ActionLink>
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        )}
        <PageControls
          page={page}
          pageSize={20}
          count={totalCount ?? 0}
          busy={busy}
          onPageChange={setPage}
        />
      </>
    ) : hasFilters ? (
      <EmptyState>
        <p className="student-empty-copy">No students match these filters.</p>
        <button
          type="button"
          className="secondary-button"
          onClick={clearFilters}
        >
          Clear filters
        </button>
      </EmptyState>
    ) : (
      <EmptyState>No students registered yet.</EmptyState>
    )}

    {editing !== null && (
      <StudentForm
        key={editing.id ?? 'new'}
        initial={editing}
        classes={classes || []}
        gradeOptions={gradeOptions}
        fallbackFocus={directoryHeadingRef}
        onSaved={handleSaved}
        onDeleted={handleDeleted}
        onViewHistory={student => {
          setEditing(null)
          setHistoryStudent(student)
        }}
        onClose={() => setEditing(null)}
      />
    )}

    {historyStudent && (
      <FeeHistory
        student={historyStudent}
        onClose={() => setHistoryStudent(null)}
      />
    )}
  </>
}
