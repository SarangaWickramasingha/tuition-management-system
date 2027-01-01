import { cachedGet, clearResponseCache, invalidateAfterMutation, peek } from './cache.js'

// Pass endpoint paths like '/students/' with one leading slash. This client adds
// the API prefix and trims only the base so Django's final slash stays intact.
const API = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '')

let csrfTokenValue = ''
let sessionUserId = null
let sessionVersion = 0
let sessionCheck = null

function resetSession(user = null, token = '') {
  sessionVersion += 1
  sessionCheck = null
  sessionUserId = user?.id ?? null
  csrfTokenValue = token
  clearResponseCache()
}

function reportSession(user) {
  if (!user || sessionUserId !== user.id) resetSession(user)
  else clearResponseCache()
  window.dispatchEvent(new CustomEvent('api-session', { detail: user }))
}

// A session-authenticated endpoint may return 403 for either expiry or denied access.
// Share the probe across failures and never replay the original request.
function recheckSession() {
  if (sessionCheck) return sessionCheck
  const version = sessionVersion
  sessionCheck = freshGet('/auth/me/').then(user => {
    if (version === sessionVersion) reportSession(user)
  }).catch(error => {
    if (version === sessionVersion && error.status === 401) reportSession(null)
  }).finally(() => {
    if (version === sessionVersion) sessionCheck = null
  })
  return sessionCheck
}

function csrfToken() {
  if (csrfTokenValue) return csrfTokenValue
  const item = document.cookie.split('; ').find(value => value.startsWith('csrftoken='))
  return item ? decodeURIComponent(item.split('=').slice(1).join('=')) : ''
}

export async function request(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase()
  const cacheable = method === 'GET' && /^\/(dashboard|teachers|classes|students|fees|settings)(\/|\?|$)/.test(path)
  if (cacheable && !options.headers && !options.signal) return cachedGet(path, freshGet)

  const result = await sendRequest(path, options, method)
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && !['/auth/login/', '/auth/logout/'].includes(path)) {
    invalidateAfterMutation(path)
  }
  return result
}

export function freshGet(path) {
  return sendRequest(path, {}, 'GET')
}

export async function responseError(response, download = false) {
  const body = await response.json().catch(() => ({}))
  const retryAfter = response.headers.get('Retry-After')
  const fields = download
    ? Object.values(body ?? {}).flat().join(' ')
    : Object.entries(body ?? {}).map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(', ') : value}`).join(' · ')
  let message = body?.detail || fields || (download ? 'Download failed' : `Request failed (${response.status})`)
  if (response.status === 429 && retryAfter) {
    const when = /^\d+$/.test(retryAfter)
      ? `in ${retryAfter} second${retryAfter === '1' ? '' : 's'}`
      : `after ${retryAfter}`
    message = `Too many requests. Try again ${when}.`
  }
  return Object.assign(new Error(message), { status: response.status, payload: body, retryAfter })
}

async function checkedFetch(path, options) {
  const version = sessionVersion
  const response = await fetch(`${API}${path}`, { ...options, credentials: 'include' })
  if (response.ok) return response
  // The session probe and sign-in flow handle their own failures.
  if (version === sessionVersion && !['/auth/me/', '/auth/csrf/', '/auth/login/'].includes(path)) {
    if (response.status === 401) reportSession(null)
    else if (response.status === 403) await recheckSession()
  }
  return response
}

async function sendRequest(path, options, method) {
  const headers = { 'Content-Type': 'application/json', ...options.headers }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && csrfToken()) headers['X-CSRFToken'] = csrfToken()
  const response = await checkedFetch(path, { ...options, headers })
  if (!response.ok) throw await responseError(response)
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
  me: async () => {
    const version = sessionVersion
    try {
      const user = await freshGet('/auth/me/')
      if (version === sessionVersion && sessionUserId !== user.id) resetSession(user)
      return user
    } catch (error) {
      if (version === sessionVersion && error.status === 401) resetSession()
      throw error
    }
  },
  login: async (username, password) => {
    const csrf = await request('/auth/csrf/')
    csrfTokenValue = csrf.csrfToken || ''
    const user = await request('/auth/login/', { method: 'POST', headers: { 'X-CSRFToken': csrfToken() }, body: JSON.stringify({ username, password }) })
    resetSession(user, user.csrfToken || csrfTokenValue)
    return user
  },
  logout: async () => {
    await request('/auth/logout/', { method: 'POST', headers: { 'X-CSRFToken': csrfToken() }, body: '{}' })
    resetSession()
  },
  settings: cachedLoader(() => '/settings/'),
  saveSettings: (data, partial = false) => request('/settings/', { method: partial ? 'PATCH' : 'PUT', body: JSON.stringify(data) }),
  changeCredentials: data => request('/auth/change-credentials/', { method: 'POST', body: JSON.stringify(data) }),
  download: async (path, filename) => {
    const response = await checkedFetch(path)
    if (!response.ok) throw await responseError(response, true)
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
