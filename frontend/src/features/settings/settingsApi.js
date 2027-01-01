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

const settingsDateTimeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Colombo',
  dateStyle: 'medium',
  timeStyle: 'short',
})

export function settingsTimestamp(iso) {
  if (!iso) return 'No update recorded'
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return 'No update recorded'
  return settingsDateTimeFormat.format(parsed)
}
