import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Settings from '../features/settings/Settings'
import AuditHistory from '../features/settings/AuditHistory'
import { clearResponseCache } from '../api/cache'

const settingsPayload = {
  institute_name: 'APT Tuition',
  phone: '0112345678',
  address: 'Colombo',
  commission_percentage: '5.00',
  currency: 'LKR',
}

const sampleEvents = [
  {
    id: 3,
    actor: 'audit_admin',
    action: 'commission_updated',
    entity: 'SystemSettings',
    entity_id: '1',
    changes: {
      commission_percentage: '8.00',
      previous_rate: '7.50',
    },
    created_at: '2026-12-23T12:43:00+05:30',
  },
  {
    id: 2,
    actor: null,
    action: 'payment_recorded',
    entity: 'FeeRecord',
    entity_id: '42',
    changes: {
      status: 'Paid',
      amount: '3000.00',
    },
    created_at: '2026-12-22T09:15:00+05:30',
  },
]

const adminWithAudit = {
  id: 1,
  username: 'audit_admin',
  permissions: ['office', 'classes.read', 'settings', 'reports.all', 'audit.read'],
  teacher_id: null,
}

const adminWithoutAudit = {
  id: 2,
  username: 'settings_admin',
  permissions: ['office', 'classes.read', 'settings'],
  teacher_id: null,
}

afterEach(() => {
  cleanup()
  clearResponseCache()
  vi.unstubAllGlobals()
})

test('hides audit history and skips /api/audit/ when user lacks audit.read', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(settingsPayload))
  vi.stubGlobal('fetch', fetch)

  render(<Settings account={adminWithoutAudit} />)
  expect(await screen.findByText('Institute details')).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Audit history' })).toBeNull()
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/settings/'])
})

test('shows audit history inside Settings when user has audit.read', async () => {
  const fetch = vi.fn(url => {
    if (url === '/api/settings/') return Promise.resolve(Response.json(settingsPayload))
    if (url === '/api/audit/') return Promise.resolve(Response.json(sampleEvents))
    return Promise.reject(new Error(`Unexpected URL: ${url}`))
  })
  vi.stubGlobal('fetch', fetch)

  render(<Settings account={adminWithAudit} />)
  expect(await screen.findByRole('heading', { name: 'Audit history' })).toBeTruthy()
  expect(await screen.findByText('audit_admin')).toBeTruthy()
  expect(screen.getByText('System / removed')).toBeTruthy()
  expect(screen.getByText('System settings')).toBeTruthy()
  expect(screen.getByText('Fee record')).toBeTruthy()
  expect(screen.getByText('8.00')).toBeTruthy()
  expect(screen.getByText('3000.00')).toBeTruthy()
  expect(screen.getByText('2 events')).toBeTruthy()
  expect(fetch).toHaveBeenCalledWith(
    '/api/audit/',
    expect.objectContaining({ credentials: 'include' }),
  )
})

test('renders loading state before resolving and filters via /api/audit/?action=...', async () => {
  let resolveInitial
  const initialPromise = new Promise(resolve => { resolveInitial = resolve })
  const fetch = vi.fn()
    .mockReturnValueOnce(initialPromise)
    .mockResolvedValueOnce(Response.json([sampleEvents[1]]))
    .mockResolvedValueOnce(Response.json(sampleEvents))
  vi.stubGlobal('fetch', fetch)

  const user = userEvent.setup()
  render(<AuditHistory />)
  expect(screen.getByText('Loading audit history…')).toBeTruthy()

  resolveInitial(Response.json(sampleEvents))
  expect(await screen.findByText('audit_admin')).toBeTruthy()

  const filter = screen.getByLabelText('Filter audit history by action')
  await user.selectOptions(filter, 'payment_recorded')
  await waitFor(() => expect(fetch).toHaveBeenNthCalledWith(
    2,
    '/api/audit/?action=payment_recorded',
    expect.objectContaining({ credentials: 'include' }),
  ))
  expect(await screen.findByText('1 event')).toBeTruthy()
  expect(screen.queryByText('audit_admin')).toBeNull()

  await user.selectOptions(filter, '')
  await waitFor(() => expect(fetch).toHaveBeenNthCalledWith(
    3,
    '/api/audit/',
    expect.objectContaining({ credentials: 'include' }),
  ))
  expect(await screen.findByText('2 events')).toBeTruthy()
})

test('renders empty state for unfiltered and filtered responses', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json([]))
  vi.stubGlobal('fetch', fetch)

  const user = userEvent.setup()
  render(<AuditHistory />)
  expect(await screen.findByText('No audit events recorded yet.')).toBeTruthy()

  await user.selectOptions(screen.getByLabelText('Filter audit history by action'), 'payment_recorded')
  expect(await screen.findByText('No audit events match the selected action.')).toBeTruthy()
})

test('renders error state with retry and recovers', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ detail: 'Server error.' }, { status: 500 }))
    .mockResolvedValueOnce(Response.json(sampleEvents))
  vi.stubGlobal('fetch', fetch)

  const user = userEvent.setup()
  render(<AuditHistory />)
  expect(await screen.findByRole('alert')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('audit_admin')).toBeTruthy()
})

test('renders permission-denied state gracefully on HTTP 403', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(
    Response.json({ detail: 'You do not have permission to perform this action.' }, { status: 403 }),
  )
  vi.stubGlobal('fetch', fetch)

  render(<AuditHistory />)
  expect(await screen.findByText('Access restricted')).toBeTruthy()
  expect(screen.getByRole('alert').textContent).toMatch(/do not have permission/i)
  expect(screen.queryByRole('button', { name: 'Refresh' })).toBeNull()
})

test('audit history is strictly read-only with no edit or delete buttons', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(sampleEvents)))
  render(<AuditHistory />)
  expect(await screen.findByText('audit_admin')).toBeTruthy()
  expect(screen.queryByRole('button', { name: /edit|delete|remove|save/i })).toBeNull()
})

test('refresh button reloads audit history with fresh data', async () => {
  const updatedEvents = [
    {
      id: 4,
      actor: 'fresh_admin',
      action: 'settings_updated',
      entity: 'SystemSettings',
      entity_id: '1',
      changes: { currency: 'USD' },
      created_at: '2026-12-23T13:55:00+05:30',
    },
    ...sampleEvents,
  ]
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json(sampleEvents))
    .mockResolvedValueOnce(Response.json(updatedEvents))
  vi.stubGlobal('fetch', fetch)

  const user = userEvent.setup()
  render(<AuditHistory />)
  expect(await screen.findByText('2 events')).toBeTruthy()

  await user.click(screen.getByRole('button', { name: 'Refresh' }))
  expect(await screen.findByText('fresh_admin')).toBeTruthy()
  expect(screen.getByText('3 events')).toBeTruthy()
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(fetch).toHaveBeenNthCalledWith(
    2,
    '/api/audit/',
    expect.objectContaining({ credentials: 'include' }),
  )
})

test('renders "No details" when event changes are empty', async () => {
  const eventWithoutChanges = [
    {
      id: 5,
      actor: 'audit_admin',
      action: 'settings_updated',
      entity: 'SystemSettings',
      entity_id: '1',
      changes: {},
      created_at: '2026-12-23T14:00:00+05:30',
    },
  ]
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(eventWithoutChanges)))

  render(<AuditHistory />)
  expect(await screen.findByText('No details')).toBeTruthy()
})

test('unknown custom actions appear in the filter with readable labels', async () => {
  const customEvents = [
    {
      id: 6,
      actor: 'audit_admin',
      action: 'statement.finalized',
      entity: 'TeacherStatement',
      entity_id: '9',
      changes: { month: '12', year: '2026' },
      created_at: '2026-12-23T14:05:00+05:30',
    },
  ]
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json(customEvents))
    .mockResolvedValueOnce(Response.json(customEvents))
  vi.stubGlobal('fetch', fetch)

  const user = userEvent.setup()
  render(<AuditHistory />)
  const badge = await screen.findByTitle('statement.finalized')
  expect(badge.textContent).toBe('Statement finalized')
  expect(screen.getByText('TeacherStatement')).toBeTruthy()

  const filter = screen.getByLabelText('Filter audit history by action')
  const customOption = screen.getByRole('option', { name: 'Statement finalized' })
  expect(customOption.value).toBe('statement.finalized')

  await user.selectOptions(filter, 'statement.finalized')
  await waitFor(() => expect(fetch).toHaveBeenNthCalledWith(
    2,
    '/api/audit/?action=statement.finalized',
    expect.objectContaining({ credentials: 'include' }),
  ))
})
