import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import App from '../App'
import { clearResponseCache } from '../api/cache'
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

test.each(['/', '/missing'])('teacher landing from %s only loads the assigned schedule', async path => {
  const fixture = { id: 4, teacher: 2, class_name: 'English', grade: 'Grade 8', day_of_week: 'Monday', time: '10:00' }
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json(teacher))
    .mockResolvedValueOnce(Response.json([fixture]))
  const user = openApp(fetch, path)
  expect(await screen.findByText('English')).toBeTruthy()
  expect(screen.getByTestId('location').textContent).toBe('/classes')
  const nav = screen.getByRole('navigation')
  expect(within(nav).getAllByRole('link').map(link => link.pathname)).toEqual(['/classes', '/fees'])
  expect(screen.getByRole('link', { name: 'Tuition Register' }).pathname).toBe('/classes')
  expect(screen.queryByRole('button', { name: 'Add class' })).toBeNull()

  const menuButton = screen.getByRole('button', { name: 'Open navigation menu' })
  await user.click(menuButton)
  expect(nav.classList.contains('is-open')).toBe(true)
  expect(document.activeElement).toBe(within(nav).getByRole('button', { name: 'Close navigation menu' }))
  await user.keyboard('{Escape}')
  expect(document.activeElement).toBe(menuButton)
  await user.click(menuButton)
  await user.click(within(nav).getByRole('link', { name: 'My payments' }))
  expect(nav.classList.contains('is-open')).toBe(false)
  expect(screen.getByRole('heading', { name: 'My payments' })).toBeTruthy()
  expect(screen.queryByText('Fee register')).toBeNull()
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/auth/me/', '/api/classes/'])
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

test('a denied class request explains the access limit without retrying', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json(teacher))
    .mockResolvedValueOnce(Response.json({ detail: 'Forbidden' }, { status: 403 }))
  openApp(fetch, '/classes')
  expect(await screen.findByText(/class access isn’t enabled/i)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(2)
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
