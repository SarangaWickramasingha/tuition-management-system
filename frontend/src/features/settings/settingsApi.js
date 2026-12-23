import { freshGet } from '../../api'

export function getAuditHistory({ action = '', actor = '' } = {}) {
  const params = new URLSearchParams()
  const trimmedAction = action.trim()
  const trimmedActor = String(actor ?? '').trim()
  if (trimmedAction) params.set('action', trimmedAction)
  if (trimmedActor) params.set('actor', trimmedActor)
  const query = params.toString()
  return freshGet(`/audit/${query ? `?${query}` : ''}`)
}
