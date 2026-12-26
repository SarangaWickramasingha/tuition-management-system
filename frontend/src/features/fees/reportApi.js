import { freshGet, request } from '../../api/client.js'

function parsePeriod(period) {
  const [year, month] = String(period || '').split('-').map(Number)
  return { month, year }
}

export function createRequestKey(statementId) {
  if (globalThis.crypto?.randomUUID) {
    return `stmt-${statementId}-${globalThis.crypto.randomUUID()}`
  }
  return `stmt-${statementId}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export function loadPreview(period) {
  const { month, year } = parsePeriod(period)
  return freshGet(`/fees/teacher-summary/?${new URLSearchParams({ month, year })}`)
}

export function loadStatements(period) {
  const { month, year } = parsePeriod(period)
  return freshGet(`/statements/?${new URLSearchParams({ month, year })}`)
}

export function finalizeStatement(teacherId, period) {
  const { month, year } = parsePeriod(period)
  return request('/statements/finalize/', {
    method: 'POST',
    body: JSON.stringify({ teacher_id: teacherId, month, year }),
  })
}

export function createAdjustment(statementId, { amount, reason, requestKey }) {
  return request(`/statements/${statementId}/adjustments/`, {
    method: 'POST',
    body: JSON.stringify({
      amount,
      reason,
      request_key: requestKey,
    }),
  })
}
