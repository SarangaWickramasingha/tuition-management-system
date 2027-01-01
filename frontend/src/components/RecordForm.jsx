import { useState } from 'react'
import { ConfirmModal, Field, Modal } from './Common'

const phonePattern = /^\+?[0-9][0-9\s-]*$/
const namePattern = /^[\p{L}\p{M}\s.'’-]+$/u
const studentIdPattern = /^[A-Za-z0-9_-]+$/
const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

function validateField(field, value, values) {
  const text = typeof value === 'string' ? value.trim() : value
  if (field.required !== false && (text === '' || text === null || text === undefined || (Array.isArray(text) && !text.length))) return `${field.label} is required.`
  if (text === '' || text === null || text === undefined) return ''
  if (field.minLength && String(text).length < field.minLength) return `${field.label} must be at least ${field.minLength} characters.`
  if (field.maxLength && String(text).length > field.maxLength) return `${field.label} cannot exceed ${field.maxLength} characters.`
  if (field.type === 'select' && field.options && !Array.isArray(field.options) && typeof field.options !== 'function') return ''
  if (field.pattern && !field.pattern.test(String(text))) return field.patternMessage || `Enter a valid ${field.label.toLowerCase()}.`
  if (field.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return 'Enter a valid email address.'
  if (field.name === 'day_of_week' && !weekdays.includes(text)) return 'Choose a day from Monday to Sunday.'
  if (field.type === 'tel') {
    const digits = text.replace(/\D/g, '')
    if (!phonePattern.test(text) || digits.length < 9 || digits.length > 15) return 'Enter a phone number with 9–15 digits.'
  }
  if (field.type === 'number' && (Number.isNaN(Number(text)) || (field.min !== undefined && Number(text) < Number(field.min)))) return `${field.label} must be ${field.min ?? 'a valid number'} or more.`
  if (field.name === 'end_time' && text && values.time && text <= values.time) return 'End time must be later than start time.'
  if (field.name === 'name' && text && !namePattern.test(text)) return 'Use letters, spaces, and basic punctuation only.'
  if (field.name === 'student_id' && text && !studentIdPattern.test(text)) return 'Use letters, numbers, hyphens, or underscores only.'
  return ''
}

function parseServerErrors(error, fields) {
  const fieldErrors = {}
  let formError = ''
  try {
    const payload = error.payload || JSON.parse(error.message)
    const parsed = payload.detail ? { non_field_errors: payload.detail } : payload
    Object.entries(parsed).forEach(([key, value]) => {
      const message = Array.isArray(value) ? value.map(item => typeof item === 'string' ? item : item.message || String(item)).join(' ') : String(value)
      if (fields.some(field => field.name === key)) fieldErrors[key] = message
      else formError += `${formError ? ' ' : ''}${message}`
    })
  } catch {
    const match = error.message.match(/^([a-z_]+):\s*(.*)$/i)
    const field = match && fields.find(item => item.name === match[1])
    if (field) fieldErrors[field.name] = match[2]
    else formError = error.message
  }
  return { fieldErrors, formError }
}

export function RecordForm({ title, initial, fields, onSave, onDelete, onClose, wide, recordName, fallbackFocus }) {
  const [values, setValues] = useState(initial || {})
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirm, setConfirm] = useState('')
  const editing = Boolean(initial?.id)
  const set = (key, value) => {
    setValues(current => ({ ...current, [key]: value }))
    setErrors(current => ({ ...current, [key]: '' }))
    setError('')
  }

  function validate() {
    const next = {}
    fields.forEach(field => {
      const fieldError = validateField(field, values[field.name], values)
      if (fieldError) next[field.name] = fieldError
    })
    if (values.subject?.trim() && values.subject.trim().length < 2) next.subject = 'Subject must be at least 2 characters.'
    setErrors(next)
    return Object.keys(next).length === 0
  }

  function submit(event) {
    event.preventDefault()
    setError('')
    if (validate()) setConfirm('save')
  }

  async function confirmSave() {
    setSaving(true)
    try {
      const normalized = Object.fromEntries(Object.entries(values).map(([key, value]) => {
        if (typeof value !== 'string') return [key, value]
        const trimmed = value.trim()
        if (key === 'end_time' && trimmed === '') return [key, null]
        return [key, trimmed]
      }))
      await onSave(normalized)
      onClose()
    } catch (saveError) {
      const mapped = parseServerErrors(saveError, fields)
      setErrors(mapped.fieldErrors)
      setError(mapped.formError)
      setConfirm('')
    } finally {
      setSaving(false)
    }
  }

  async function confirmDelete() {
    setSaving(true)
    try {
      await onDelete()
      onClose()
    } catch (deleteError) {
      const mapped = parseServerErrors(deleteError, fields)
      setErrors(mapped.fieldErrors)
      setError(mapped.formError)
      setConfirm('')
    } finally {
      setSaving(false)
    }
  }

  const displayLabel = String(recordName || values.name || values.full_name || values.class_name || '').trim()
  const confirmMessage = confirm === 'delete'
    ? `Are you sure you want to delete ${displayLabel || title}? This action cannot be undone.`
    : editing
      ? `Are you sure you want to save changes to ${displayLabel || 'this record'}?`
      : `Are you sure you want to add ${displayLabel || `this new ${title.replace(/^(Add|Register)\s+/i, '').toLowerCase()}`}?`

  return <>
    <Modal title={title} onClose={onClose} wide={wide} busy={saving} fallbackFocus={fallbackFocus}>
      <form onSubmit={submit} className="record-form" noValidate>
        <div className="form-grid">
          {fields.map(field => <Field key={field.name} label={field.label} className={field.wide ? 'span-2' : ''}>
            {field.type === 'select'
              ? <select multiple={field.multiple} required={field.required !== false} aria-invalid={Boolean(errors[field.name])} value={values[field.name] ?? (field.multiple ? [] : '')} onChange={event => {
                const next = field.multiple ? Array.from(event.target.selectedOptions, option => Number(option.value)) : event.target.value
                set(field.name, field.number && !field.multiple ? Number(next) : next)
                field.onChange?.(next)
              }}>
                {!field.multiple && <option value="">Select {field.label.toLowerCase()}</option>}
                {(typeof field.options === 'function' ? field.options(values) : field.options).map(option => typeof option === 'string'
                  ? <option key={option} value={option}>{option}</option>
                  : <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
              : <input required={field.required !== false} aria-invalid={Boolean(errors[field.name])} type={field.type || 'text'} min={field.min} maxLength={field.maxLength} step={field.step} value={values[field.name] ?? ''} onChange={event => set(field.name, field.number ? event.target.value === '' ? '' : Number(event.target.value) : event.target.value)} />}
            {errors[field.name] && <small className="field-error" role="alert">{errors[field.name]}</small>}
          </Field>)}
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="form-footer">
          {onDelete && <button type="button" className="danger-link" disabled={saving} onClick={() => setConfirm('delete')}>Delete</button>}
          <div className="form-actions"><button type="button" className="secondary-button" disabled={saving} onClick={onClose}>Cancel</button><button type="submit" className="primary-button compact" disabled={saving}>{editing ? 'Save changes' : 'Continue'}</button></div>
        </div>
      </form>
    </Modal>
    {confirm && <ConfirmModal title={confirm === 'delete' ? 'Confirm deletion' : 'Confirm changes'} message={confirmMessage} confirmLabel={confirm === 'delete' ? 'Delete record' : editing ? 'Save changes' : 'Confirm and save'} danger={confirm === 'delete'} busy={saving} fallbackFocus={fallbackFocus} onConfirm={confirm === 'delete' ? confirmDelete : confirmSave} onCancel={() => setConfirm('')} />}
  </>
}
