import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { EmptyState } from '../components/Common'
import { api, freshGet, request, subscribeToCacheUpdates } from '../api'
import { clearResponseCache } from '../api/cache'

afterEach(() => {
  cleanup()
  clearResponseCache()
})

test('renders the shared empty state', () => {
  render(<EmptyState>No classes yet</EmptyState>)
  expect(screen.getByText('No classes yet')).toBeTruthy()
})

test('health is public and a signed-out session keeps its error details', async () => {
  const payload = { detail: 'Authentication required.' }
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ status: 'ok' }))
    .mockResolvedValueOnce(Response.json(payload, { status: 401 }))
  vi.stubGlobal('fetch', fetch)

  await expect(request('/health/')).resolves.toEqual({ status: 'ok' })
  await expect(api.me()).rejects.toMatchObject({ status: 401, payload })
})

test.each([
  [undefined, '/api/health/'],
  ['/api', '/api/health/'],
  ['/api/', '/api/health/'],
  ['https://example.test/school/api///', 'https://example.test/school/api/health/'],
])('VITE_API_URL=%s sends one request to %s', async (base, expected) => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ status: 'ok' }))
  vi.stubGlobal('fetch', fetch)
  vi.stubEnv('VITE_API_URL', base)
  // The client reads Vite's configuration when the module loads.
  vi.resetModules()
  try {
    const client = await import('../api/client.js')
    await client.request('/health/')
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0][0]).toBe(expected)
  } finally {
    vi.unstubAllEnvs()
    vi.resetModules()
  }
})

test('freshGet bypasses cached results and keeps session credentials', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json([{ id: 1 }]))
    .mockResolvedValueOnce(Response.json([{ id: 2 }]))
  vi.stubGlobal('fetch', fetch)
  const listener = vi.fn()
  const unsubscribe = subscribeToCacheUpdates(listener)
  try {
    const [a, b] = await Promise.all([api.teachers(), api.teachers()])
    expect(a).toEqual([{ id: 1 }])
    expect(b).toEqual(a)
    expect(listener).toHaveBeenCalledWith('/teachers/', a)
    expect(api.teachers.getCachedData()).toEqual(a)
    expect(await api.teachers()).toEqual(a)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(await freshGet('/teachers/')).toEqual([{ id: 2 }])
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch).toHaveBeenLastCalledWith(
      expect.stringMatching(/\/teachers\/$/), expect.objectContaining({ credentials: 'include' }),
    )
  } finally {
    unsubscribe()
  }
})

test('writes send the CSRF token and preserve a conflict response', async () => {
  const payload = { detail: 'Payment already recorded.' }
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ csrfToken: 'initial' }))
    .mockResolvedValueOnce(Response.json({ username: 'office', csrfToken: 'renewed' }))
    .mockResolvedValueOnce(Response.json(payload, { status: 409 }))
  vi.stubGlobal('fetch', fetch)
  await api.login('office', 'test-only')
  await expect(api.markPaid(1, '2026-12-21')).rejects.toMatchObject({ status: 409, payload })
  expect(fetch.mock.calls[2][1]).toMatchObject({
    method: 'PATCH', credentials: 'include', headers: { 'X-CSRFToken': 'renewed' },
  })
})
