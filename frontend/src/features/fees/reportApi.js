import { freshGet } from '../../api/client.js'

export function loadPreview(period) {
  const [year, month] = String(period || '').split('-').map(Number)
  return freshGet(`/fees/teacher-summary/?${new URLSearchParams({ month, year })}`)
}
