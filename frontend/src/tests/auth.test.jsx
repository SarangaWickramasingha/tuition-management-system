import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import App from '../App'
import { can } from '../features/auth/session'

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
  [teacher, 'Teacher account'],
  [{ ...office, permissions: [] }, 'No access assigned'],
])('a restricted session stays out of the office register', async (account, heading) => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(account))
  openApp(fetch, '/fees')
  expect(await screen.findByRole('heading', { name: heading })).toBeTruthy()
  expect(screen.queryByRole('navigation')).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('office users cannot mount settings through a direct link', async () => {
  openApp(vi.fn().mockResolvedValueOnce(Response.json(office)), '/settings')
  expect(await screen.findByText(/requires administrator access/i)).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'Settings' })).toBeNull()
  expect(screen.queryByText('Account settings')).toBeNull()
})

test('an administrator can restore a settings session', async () => {
  const admin = { ...office, username: 'admin', permissions: [...office.permissions, 'settings'] }
  openApp(vi.fn().mockResolvedValueOnce(Response.json(admin)), '/settings')
  expect(await screen.findByRole('heading', { name: 'Account settings' })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Settings' })).toBeTruthy()
})
