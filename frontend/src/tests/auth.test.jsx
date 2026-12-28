import { afterEach, expect, test, vi } from 'vitest'
import { act, cleanup, render, renderHook, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import App from '../App'
import { api, freshGet, request, subscribeToCacheUpdates } from '../api'
import { cachedGet, clearResponseCache, peek } from '../api/cache'
import { useLoad } from '../hooks/useLoad'
import { allowedPath, can } from '../features/auth/session'

vi.mock('../features/students/Students', () => ({ default: () => <h1>Student records</h1> }))
vi.mock('../features/settings/Settings', () => ({ default: () => <h1>Account settings</h1> }))

const office = { id: 9, username: 'office', permissions: ['office', 'classes.read'], teacher_id: null }
const teacher = { id: 7, username: 'tutor', permissions: ['classes.read', 'reports.own'], teacher_id: 2 }
const signedOut = () => Response.json({ detail: 'Authentication required.' }, { status: 401 })

function Location() {
  const { pathname, search } = useLocation()
  return <span data-testid="location">{pathname}{search}</span>
}

function openApp(fetch, path = '/students?grade=7') {
  vi.stubGlobal('fetch', fetch)
  render(<MemoryRouter initialEntries={[path]}><App /><Location /></MemoryRouter>)
  return userEvent.setup()
}

async function signIn(user) {
  await user.type(await screen.findByLabelText('Username'), 'office')
  await user.type(screen.getByLabelText('Password'), 'test-password')
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
}

afterEach(() => {
  cleanup()
  clearResponseCache()
  vi.unstubAllGlobals()
})

test('capability checks require an explicit permission in an array', () => {
  expect(can(teacher, 'reports.own')).toBe(true)
  expect(can(teacher, 'reports.all')).toBe(false)
  expect(can(null, 'office')).toBe(false)
  expect(can({ permissions: 'office' }, 'office')).toBe(false)
})

test('a network failure during startup offers retry and restores the requested page', async () => {
  const fetch = vi.fn().mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce(Response.json(office))
  const user = openApp(fetch)
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(screen.queryByLabelText('Password')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByRole('heading', { name: 'Student records' })).toBeTruthy()
  expect(screen.getByText('office')).toBeTruthy()
  expect(screen.getByTestId('location').textContent).toBe('/students?grade=7')
  expect(fetch).toHaveBeenCalledTimes(2)
})

test('login keeps the deep link and logout uses the refreshed CSRF token', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(signedOut())
    .mockResolvedValueOnce(Response.json({ csrfToken: 'initial' }))
    .mockResolvedValueOnce(Response.json({ ...office, csrfToken: 'rotated' }))
    .mockResolvedValueOnce(Response.json({}))
  const user = openApp(fetch)
  await signIn(user)
  expect(await screen.findByRole('heading', { name: 'Student records' })).toBeTruthy()
  expect(screen.getByTestId('location').textContent).toBe('/students?grade=7')
  expect(fetch.mock.calls[2][1].headers['X-CSRFToken']).toBe('initial')
  expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ username: 'office', password: 'test-password' })
  await user.click(screen.getByRole('button', { name: 'Sign out' }))
  expect(await screen.findByLabelText('Username')).toBeTruthy()
  expect(screen.getByTestId('location').textContent).toBe('/')
  expect(fetch.mock.calls.map(([path]) => path)).toEqual([
    '/api/auth/me/', '/api/auth/csrf/', '/api/auth/login/', '/api/auth/logout/',
  ])
  expect(fetch.mock.calls[3][1].headers['X-CSRFToken']).toBe('rotated')
  for (const [, options] of fetch.mock.calls) expect(options.credentials).toBe('include')
})

test('a rejected password and a failed connection explain different next steps', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(signedOut())
    .mockResolvedValueOnce(Response.json({ csrfToken: 'initial' }))
    .mockResolvedValueOnce(Response.json({ detail: 'Incorrect username or password.' }, { status: 401 }))
    .mockRejectedValueOnce(new TypeError('offline'))
  const user = openApp(fetch)
  await signIn(user)
  expect((await screen.findByRole('alert')).textContent).toMatch(/incorrect username or password/i)
  expect(screen.getByLabelText('Password').getAttribute('aria-invalid')).toBe('true')
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/connection/i)
  expect(screen.getByLabelText('Password').getAttribute('aria-invalid')).toBe('false')
  expect(screen.getByLabelText('Username').value).toBe('office')
})

test('a failed logout keeps the account visible until a retry succeeds', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json(office))
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(Response.json({}))
  const user = openApp(fetch)
  await user.click(await screen.findByRole('button', { name: 'Sign out' }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/sign-out/i)
  expect(screen.getByText('office')).toBeTruthy()
  expect(screen.getByTestId('location').textContent).toBe('/students?grade=7')
  await user.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByLabelText('Username')).toBeTruthy()
  expect(screen.queryByText('office')).toBeNull()
})

test.each([
  { ...office, permissions: [] },
  { ...teacher, teacher_id: null },
])('an unassigned or unlinked account mounts no data loaders', async account => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(account))
  openApp(fetch, '/fees')
  expect(await screen.findByRole('heading', { name: 'No access assigned' })).toBeTruthy()
  expect(screen.queryByRole('navigation')).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('only explicit page grants are routable', () => {
  const paths = ['/', '/teachers', '/classes', '/students', '/fees', '/settings', '/unknown']
  expect(paths.filter(path => allowedPath(office, path))).toEqual(['/', '/teachers', '/classes', '/students', '/fees'])
  expect(paths.filter(path => allowedPath(teacher, path))).toEqual(['/classes', '/fees'])
  expect(paths.filter(path => allowedPath(null, path))).toEqual([])
})

test('the open drawer wraps Tab in both directions and releases focus on dismissal', async () => {
  const user = openApp(vi.fn().mockResolvedValueOnce(Response.json(office)))
  const trigger = await screen.findByRole('button', { name: 'Open navigation menu' })
  const nav = screen.getByRole('navigation')
  const close = within(nav).getByRole('button', { name: 'Close navigation menu' })
  const links = within(nav).getAllByRole('link')
  await user.click(trigger)
  expect(trigger.getAttribute('aria-expanded')).toBe('true')
  expect(screen.getByRole('main').hasAttribute('inert')).toBe(true)
  expect(document.activeElement).toBe(close)
  await user.tab({ shift: true })
  expect(document.activeElement).toBe(links.at(-1))
  await user.tab()
  expect(document.activeElement).toBe(close)
  await user.tab()
  expect(document.activeElement).toBe(links[0])
  await user.keyboard('{Escape}')
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  expect(screen.getByRole('main').hasAttribute('inert')).toBe(false)
  expect(document.activeElement).toBe(trigger)
  links.at(-1).focus()
  await user.tab()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Sign out' }))
  await user.click(trigger)
  await user.click(document.querySelector('.drawer-backdrop'))
  expect(document.activeElement).toBe(trigger)
  await user.click(trigger)
  await user.click(close)
  expect(document.activeElement).toBe(trigger)
})

test('resizing to desktop closes the drawer and releases the resize listener', async () => {
  const media = new EventTarget()
  const remove = vi.spyOn(media, 'removeEventListener')
  vi.stubGlobal('matchMedia', () => media)
  const user = openApp(vi.fn().mockResolvedValueOnce(Response.json(office)))
  const trigger = await screen.findByRole('button', { name: 'Open navigation menu' })
  await user.click(trigger)
  act(() => { media.dispatchEvent(Object.assign(new Event('change'), { matches: true })) })
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Students' }))
  expect(remove).toHaveBeenCalledWith('change', expect.any(Function))
  await user.click(trigger)
  cleanup()
  expect(remove).toHaveBeenCalledTimes(2)
})

test('office staff see the register without loading administrator payout reports', async () => {
  const fetch = vi.fn(url => {
    if (url === '/api/auth/me/') return Promise.resolve(Response.json(office))
    if (url === '/api/classes/') return Promise.resolve(Response.json([]))
    if (url.startsWith('/api/fees/?')) return Promise.resolve(Response.json({ count: 0, results: [], total_amount: '0.00' }))
    return Promise.reject(new Error(`Unexpected URL: ${url}`))
  })
  openApp(fetch, '/fees')
  expect(await screen.findByText('Fee register')).toBeTruthy()
  expect(screen.queryByRole('tab', { name: 'Teacher Payment' })).toBeNull()
  expect(fetch.mock.calls.map(([url]) => url.split('?')[0]).sort()).toEqual([
    '/api/auth/me/', '/api/classes/', '/api/fees/',
  ])
})

test.each(['/', '/missing'])('teacher landing from %s only loads the assigned schedule', async path => {
  const fixture = { id: 4, teacher: 2, class_name: 'English', grade: 'Grade 8', day_of_week: 'Monday', time: '10:00' }
  const preview = {
    month: 12,
    year: 2026,
    commission_percentage: 5,
    totals: { total_collected: 3000, system_commission: 150, teacher_payout: 2850 },
    teachers: [{ teacher_id: 2, teacher_name: 'Tutor', total_collected: 3000, system_commission: 150, teacher_payout: 2850 }],
    classes: [{ class_id: 4, class_name: 'English', subject: 'English', teacher_id: 2, teacher_name: 'Tutor', enrolled_students: 1, total_collected: 3000, system_commission: 150, teacher_payout: 2850 }],
  }
  const fetch = vi.fn(url => {
    if (url === '/api/auth/me/') return Promise.resolve(Response.json(teacher))
    if (url === '/api/classes/') return Promise.resolve(Response.json([fixture]))
    if (url.startsWith('/api/fees/teacher-summary/?')) return Promise.resolve(Response.json(preview))
    if (url.startsWith('/api/statements/?')) return Promise.resolve(Response.json([]))
    return Promise.reject(new Error(`Unexpected URL: ${url}`))
  })
  const user = openApp(fetch, path)
  expect(await screen.findByText('English')).toBeTruthy()
  expect(screen.getByTestId('location').textContent).toBe('/classes')
  const nav = screen.getByRole('navigation')
  expect(within(nav).getAllByRole('link').map(link => link.pathname)).toEqual(['/classes', '/fees'])
  expect(screen.getByRole('link', { name: 'Tuition Register' }).pathname).toBe('/classes')
  expect(screen.queryByRole('button', { name: 'Add class' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Today' }))
  expect(screen.getByRole('heading', { name: 'Today’s classes' })).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Week' }))
  expect(screen.getByText('English')).toBeTruthy()
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/auth/me/', '/api/classes/'])

  const menuButton = screen.getByRole('button', { name: 'Open navigation menu' })
  await user.click(menuButton)
  expect(nav.classList.contains('is-open')).toBe(true)
  expect(document.activeElement).toBe(within(nav).getByRole('button', { name: 'Close navigation menu' }))
  await user.keyboard('{Escape}')
  expect(document.activeElement).toBe(menuButton)
  await user.click(menuButton)
  await user.click(within(nav).getByRole('link', { name: 'My payments' }))
  expect(nav.classList.contains('is-open')).toBe(false)
  expect(document.activeElement).toBe(menuButton)
  expect(screen.getByRole('heading', { name: 'My payments' })).toBeTruthy()
  expect(await screen.findByText('Preview')).toBeTruthy()
  expect(await screen.findByText('No finalized statements for this period yet.')).toBeTruthy()
  expect(screen.queryByText('Fee register')).toBeNull()
  expect(screen.queryByRole('tab', { name: 'Student Payment' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Add fee record' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Finalize' })).toBeNull()
  const urls = fetch.mock.calls.map(([url]) => url)
  expect(urls.slice(0, 2)).toEqual(['/api/auth/me/', '/api/classes/'])
  expect(urls.some(url => url.startsWith('/api/fees/teacher-summary/?'))).toBe(true)
  expect(urls.some(url => url.startsWith('/api/statements/?'))).toBe(true)
  expect(urls.map(url => url.split('?')[0]).sort()).toEqual([
    '/api/auth/me/', '/api/classes/', '/api/fees/teacher-summary/', '/api/statements/',
  ])
})

test.each(['/students', '/teachers', '/settings'])('a teacher cannot mount %s by address', async path => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(teacher))
  openApp(fetch, path)
  expect(await screen.findByRole('heading', { name: 'Access restricted' })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Return to my classes' }).pathname).toBe('/classes')
  expect(screen.queryByText('Student records')).toBeNull()
  expect(screen.queryByText('Account settings')).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('a denied class request rechecks the session once without retrying the class request', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json(teacher))
    .mockResolvedValueOnce(Response.json({ detail: 'Forbidden' }, { status: 403 }))
    .mockResolvedValueOnce(Response.json(teacher))
  openApp(fetch, '/classes')
  expect(await screen.findByText(/class access isn’t enabled/i)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/auth/me/', '/api/classes/', '/api/auth/me/'])
})

test('a connection failure can retry without loading the office directory', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json(teacher))
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(Response.json([]))
  const user = openApp(fetch, '/classes')
  await user.click(await screen.findByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('0 classes')).toBeTruthy()
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/auth/me/', '/api/classes/', '/api/classes/'])
})

test('office users cannot mount settings through a direct link', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(office))
  openApp(fetch, '/settings')
  expect(await screen.findByText(/requires administrator access/i)).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Return to dashboard' }).pathname).toBe('/')
  expect(screen.queryByRole('link', { name: 'Settings' })).toBeNull()
  expect(screen.queryByText('Account settings')).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('an administrator can restore a settings session', async () => {
  const admin = { ...office, username: 'admin', permissions: [...office.permissions, 'settings'] }
  openApp(vi.fn().mockResolvedValueOnce(Response.json(admin)), '/settings')
  expect(await screen.findByRole('heading', { name: 'Account settings' })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Settings' })).toBeTruthy()
})

test('throttled sign-in shows Retry-After even with a generic detail and never repeats the POST', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(signedOut())
    .mockResolvedValueOnce(Response.json({ csrfToken: 'first' }))
    .mockResolvedValueOnce(Response.json({ detail: 'Throttled.' }, { status: 429, headers: { 'Retry-After': '42' } }))
  await signIn(openApp(fetch))
  expect((await screen.findByRole('alert')).textContent).toContain('42 seconds')
  expect(screen.getByLabelText('Password').getAttribute('aria-invalid')).toBe('false')
  expect(fetch.mock.calls.map(([, init]) => init.method)).toEqual([undefined, undefined, 'POST'])
})

test('HTTP failures retain the original payload and network failures never retry a write', async () => {
  const payload = { detail: 'Request was throttled.' }
  const offline = new TypeError('offline')
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json(payload, { status: 429, headers: { 'Retry-After': '42' } }))
    .mockRejectedValueOnce(offline)
  vi.stubGlobal('fetch', fetch)
  await expect(api.download('/settings/export/', 'export.csv')).rejects.toMatchObject({
    status: 429, retryAfter: '42', payload, message: expect.stringContaining('42 seconds'),
  })
  await expect(api.save('students', null, {})).rejects.toBe(offline)
  expect(offline.status).toBeUndefined()
  expect(fetch).toHaveBeenCalledTimes(2)
})

test.each([401, 403])('expired session after a %i closes records, preserves the URL and clears cache', async status => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json(office))
    .mockResolvedValueOnce(Response.json([{ id: 1 }]))
    .mockResolvedValueOnce(Response.json({ detail: 'Expired' }, { status }))
    .mockResolvedValueOnce(signedOut())
  openApp(fetch)
  await screen.findByText('Student records')
  await api.students()
  await act(async () => {
    await expect(api.save('students', null, {})).rejects.toMatchObject({ status, retryAfter: null })
  })
  expect(await screen.findByLabelText('Username')).toBeTruthy()
  expect(screen.queryByText('Student records')).toBeNull()
  expect(api.students.getCachedData()).toBeNull()
  expect(screen.getByTestId('location').textContent).toBe('/students?grade=7')
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1)
  expect(fetch).toHaveBeenCalledTimes(status === 401 ? 3 : 4)
})

test('concurrent denied requests share one session check and revoked grants hide the open route', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json(office))
    .mockResolvedValueOnce(Response.json({}, { status: 403 }))
    .mockResolvedValueOnce(Response.json({}, { status: 403 }))
    .mockResolvedValueOnce(Response.json({ ...office, permissions: [] }))
  openApp(fetch)
  await screen.findByText('Student records')
  await act(async () => {
    await Promise.all([
      expect(freshGet('/students/1/')).rejects.toMatchObject({ status: 403 }),
      expect(api.download('/settings/export/', 'register.csv')).rejects.toMatchObject({ status: 403 }),
    ])
  })
  expect(await screen.findByText('No access assigned')).toBeTruthy()
  expect(screen.queryByText('Student records')).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(4)
})

test.each(['offline', 'denied'])('an inconclusive %s probe preserves the current account without a loop', async cause => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json(office))
    .mockResolvedValueOnce(Response.json({ detail: 'Forbidden' }, { status: 403 }))
  if (cause === 'offline') fetch.mockRejectedValueOnce(new TypeError('offline'))
  else fetch.mockResolvedValueOnce(Response.json({}, { status: 403 }))
  openApp(fetch)
  await screen.findByText('Student records')
  await expect(freshGet('/settings/')).rejects.toMatchObject({ status: 403, message: 'Forbidden' })
  expect(screen.getByText('office')).toBeTruthy()
  expect(fetch).toHaveBeenCalledTimes(3)
})

test('a delayed expiry probe cannot sign out the next account', async () => {
  const probe = Promise.withResolvers()
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json(office))
    .mockResolvedValueOnce(Response.json({}, { status: 403 }))
    .mockReturnValueOnce(probe.promise)
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json({ csrfToken: 'second' }))
    .mockResolvedValueOnce(Response.json({ ...office, id: 15, username: 'second', permissions: [] }))
  const user = openApp(fetch)
  await screen.findByText('Student records')
  const denied = expect(freshGet('/settings/')).rejects.toMatchObject({ status: 403 })
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(3))
  await user.click(screen.getByRole('button', { name: 'Sign out' }))
  await signIn(user)
  await screen.findByText('Signed in as second.')
  await act(async () => {
    probe.resolve(signedOut())
    await denied
  })
  expect(screen.getByText('Signed in as second.')).toBeTruthy()
  expect(screen.queryByLabelText('Password')).toBeNull()
})

test('switching accounts discards cached records, late responses and the old CSRF token', async () => {
  const late = Promise.withResolvers()
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ csrfToken: 'csrf' }))
    .mockResolvedValueOnce(Response.json({ ...office, csrfToken: 'old' }))
    .mockResolvedValueOnce(Response.json([{ id: 2 }]))
    .mockReturnValueOnce(late.promise)
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json({ csrfToken: 'csrf2' }))
    .mockResolvedValueOnce(Response.json({ ...teacher, csrfToken: 'new' }))
    .mockResolvedValueOnce(Response.json([{ id: 3 }]))
    .mockResolvedValueOnce(Response.json({}))
  vi.stubGlobal('fetch', fetch)
  await api.login('office', 'test')
  await api.students()
  const old = api.classes()
  await api.logout()
  expect(api.students.getCachedData()).toBeNull()
  await api.login('tutor', 'test')
  await api.classes()
  late.resolve(Response.json([{ id: 1 }]))
  await old
  expect(api.classes.getCachedData()).toEqual([{ id: 3 }])
  await api.logout()
  expect(fetch.mock.calls[8][1].headers['X-CSRFToken']).toBe('new')
  expect(api.classes.getCachedData()).toBeNull()
})

test('paged keys vary by every filter and page and share equivalent in-flight reads', async () => {
  const page = n => ({ count: 2, next: null, previous: null, results: [{ id: n }] })
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json(page(1)))
    .mockResolvedValueOnce(Response.json(page(2)))
    .mockResolvedValueOnce(Response.json(page(3)))
  vi.stubGlobal('fetch', fetch)
  const pages = await Promise.all([
    api.students('?class=1&page=1'), api.students('?page=1&class=1'),
    api.students('?class=1&page=2'), api.students('?class=2&page=1'),
  ])
  expect(pages).toEqual([page(1), page(1), page(2), page(3)])
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(api.students.getCachedData('?page=2&class=1')).toEqual(page(2))
})

test('a stale paged lookup refreshes subscribers by their original request URL', async () => {
  const path = '/students/?search=Ann&page=1&page_size=20'
  const stale = { count: 1, results: [{ id: 1 }] }
  const current = { count: 1, results: [{ id: 2 }] }
  const clock = vi.spyOn(Date, 'now')
  const listener = vi.fn()
  const unsubscribe = subscribeToCacheUpdates(listener)
  try {
    await cachedGet('/students/?page=1&page_size=20&search=Ann', async () => stale)
    clock.mockReturnValue(Date.now() + 11000)
    expect(cachedGet(path, async () => current)).toEqual(stale)
    await vi.waitFor(() => expect(listener).toHaveBeenCalledWith(path, current))
    expect(peek(path)).toEqual(current)
  } finally {
    unsubscribe()
    clock.mockRestore()
  }
})

test('a successful payment invalidates affected records while keeping unrelated lookups', async () => {
  const keys = ['/students/2/history/', '/fees/?page=3', '/dashboard/', '/reports/', '/audit/', '/statements/']
  for (const key of [...keys, '/classes/']) await cachedGet(key, async () => [1])
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ status: 'Paid' })))
  await request('/fees/7/', { method: 'PATCH', body: '{}' })
  for (const key of keys) expect(peek(key)).toBeNull()
  expect(peek('/classes/')).toEqual([1])
})

test('saving settings expires reports and audit history without evicting the student directory', async () => {
  const stale = ['/settings/', '/fees/teacher-summary/?month=12&year=2026', '/reports/', '/audit/?action=settings.changed', '/statements/']
  for (const key of [...stale, '/students/']) await cachedGet(key, async () => [1])
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ commission_percentage: '8.00' })))
  await api.saveSettings({ commission_percentage: '8.00' }, true)
  for (const key of stale) expect(peek(key)).toBeNull()
  expect(peek('/students/')).toEqual([1])
})

test('older success, failure and completion cannot overwrite a newer load', async () => {
  const first = Promise.withResolvers()
  const second = Promise.withResolvers()
  const last = Promise.withResolvers()
  const loader = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockReturnValueOnce(last.promise)
  const { result } = renderHook(() => useLoad(loader))
  act(() => { result.current.run() })
  act(() => { result.current.run() })
  await act(async () => { second.reject(new Error('obsolete')) })
  expect(result.current.busy).toBe(true)
  expect(result.current.error).toBe('')
  await act(async () => { last.resolve('current') })
  await act(async () => { first.resolve('old') })
  expect(result.current).toMatchObject({ busy: false, data: 'current', error: '' })
})
