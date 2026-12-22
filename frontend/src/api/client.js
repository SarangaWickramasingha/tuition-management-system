import { cachedGet, clearResponseCache, invalidateAfterMutation, peek } from './cache.js'

const API = import.meta.env.VITE_API_URL || '/api'
let csrfTokenValue = ''

function csrfToken() {
  if (csrfTokenValue) return csrfTokenValue
  const item = document.cookie.split('; ').find(value => value.startsWith('csrftoken='))
  return item ? decodeURIComponent(item.split('=').slice(1).join('=')) : ''
}

export async function request(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase()
  const cacheable = method === 'GET' && /^\/(dashboard|teachers|classes|students|fees|settings)(\/|\?|$)/.test(path)
  if (cacheable) return cachedGet(path, freshGet)

  const result = await sendRequest(path, options, method)
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) invalidateAfterMutation(path)
  return result
}

export function freshGet(path) {
  return sendRequest(path, {}, 'GET')
}

async function throwResponseError(response, download = false) {
  const body = await response.json().catch(() => ({}))
  const message = download
    ? Object.values(body ?? {}).flat().join(' ')
    : Object.entries(body ?? {}).map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(', ') : value}`).join(' · ')
  const error = new Error(message || (download ? 'Download failed' : `Request failed (${response.status})`))
  error.status = response.status
  error.payload = body
  throw error
}

async function sendRequest(path, options, method) {
  const headers = { 'Content-Type': 'application/json', ...options.headers }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && csrfToken()) headers['X-CSRFToken'] = csrfToken()
  const response = await fetch(`${API}${path}`, { ...options, credentials: 'include', headers })
  if (!response.ok) await throwResponseError(response)
  if (response.status === 204) return null
  return response.json()
}

function cachedLoader(pathForArgs) {
  const loader = (...args) => request(pathForArgs(...args))
  loader.cacheKey = (...args) => pathForArgs(...args)
  loader.getCachedData = (...args) => peek(pathForArgs(...args))
  return loader
}

export const api = {
  me: () => request('/auth/me/'),
  login: async (username, password) => {
    const csrf = await request('/auth/csrf/')
    csrfTokenValue = csrf.csrfToken || ''
    const user = await request('/auth/login/', { method: 'POST', headers: { 'X-CSRFToken': csrfToken() }, body: JSON.stringify({ username, password }) })
    csrfTokenValue = user.csrfToken || csrfTokenValue
    clearResponseCache()
    return user
  },
  logout: async () => {
    await request('/auth/logout/', { method: 'POST', headers: { 'X-CSRFToken': csrfToken() }, body: '{}' })
    clearResponseCache()
  },
  settings: cachedLoader(() => '/settings/'),
  saveSettings: (data, partial = false) => request('/settings/', { method: partial ? 'PATCH' : 'PUT', body: JSON.stringify(data) }),
  changeCredentials: data => request('/auth/change-credentials/', { method: 'POST', body: JSON.stringify(data) }),
  download: async (path, filename) => {
    const response = await fetch(`${API}${path}`, { credentials: 'include' })
    if (!response.ok) await throwResponseError(response, true)
    const url = URL.createObjectURL(await response.blob())
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  },
  dashboard: cachedLoader(() => '/dashboard/'),
  teachers: cachedLoader(() => '/teachers/'),
  classes: cachedLoader((params = '') => `/classes/${params}`),
  students: cachedLoader((params = '') => `/students/${params}`),
  fees: cachedLoader(() => '/fees/'),
  teacherPaymentSummary: (month, year) => cachedLoader(() => `/fees/teacher-summary/?${new URLSearchParams({ month, year })}`),
  save: (resource, id, data) => request(`/${resource}/${id ? `${id}/` : ''}`, { method: id ? 'PUT' : 'POST', body: JSON.stringify(data) }),
  remove: (resource, id) => request(`/${resource}/${id}/`, { method: 'DELETE' }),
  markPaid: (id, paidDate) => request(`/fees/${id}/`, { method: 'PATCH', body: JSON.stringify({ status: 'Paid', paid_date: paidDate }) }),
}
