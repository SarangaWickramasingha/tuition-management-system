import { freshGet, request } from '../../api/client.js'

const SCALAR_FIELDS = ['student_id', 'full_name', 'grade', 'parent_phone', 'address']

export function normalizeClassIds(ids = []) {
  return [...new Set((ids || []).map(Number).filter(Number.isFinite))]
}

export function sameClassSelection(left = [], right = []) {
  const a = normalizeClassIds(left).sort((x, y) => x - y)
  const b = normalizeClassIds(right).sort((x, y) => x - y)
  return a.length === b.length && a.every((id, index) => id === b[index])
}

export function studentChanges(fields, changedSelection, ids) {
  const body = { ...fields }
  delete body.classes
  if (changedSelection) body.classes = [...new Set(ids.map(Number))]
  return body
}

export function buildStudentPatch(initial, values, selectedIds) {
  const fields = {}
  SCALAR_FIELDS.forEach(key => {
    const prev = typeof initial?.[key] === 'string' ? initial[key].trim() : (initial?.[key] ?? '')
    const next = typeof values?.[key] === 'string' ? values[key].trim() : (values?.[key] ?? '')
    if (next !== prev) fields[key] = next
  })
  const changedSelection = !sameClassSelection(initial?.classes || [], selectedIds)
  return studentChanges(fields, changedSelection, selectedIds)
}

export function createStudent(values, selectedIds = []) {
  const body = {}
  SCALAR_FIELDS.forEach(key => {
    const raw = values?.[key] ?? ''
    body[key] = typeof raw === 'string' ? raw.trim() : raw
  })
  body.classes = normalizeClassIds(selectedIds)
  return request('/students/', { method: 'POST', body: JSON.stringify(body) })
}

export function patchStudent(id, body) {
  return request(`/students/${id}/`, { method: 'PATCH', body: JSON.stringify(body) })
}

export function deleteStudent(id) {
  return request(`/students/${id}/`, { method: 'DELETE' })
}

export function loadStudentHistory(id) {
  const numericId = Number(id)
  if (!Number.isInteger(numericId) || numericId < 1) {
    throw new Error('Choose a student')
  }
  return freshGet(`/students/${numericId}/fees/`)
}
