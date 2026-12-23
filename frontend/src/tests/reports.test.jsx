import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import TeacherSummary from '../features/fees/TeacherSummary'
import { clearResponseCache } from '../api/cache'

const samplePreview = {
  month: 12,
  year: 2026,
  commission_percentage: 5,
  totals: {
    total_collected: 3000,
    system_commission: 150,
    teacher_payout: 2850,
  },
  teachers: [
    {
      teacher_id: 2,
      teacher_name: 'Alice Teacher',
      total_collected: 3000,
      system_commission: 150,
      teacher_payout: 2850,
    },
  ],
  classes: [
    {
      class_id: 3,
      class_name: 'Maths A',
      subject: 'Maths',
      teacher_id: 2,
      teacher_name: 'Alice Teacher',
      enrolled_students: 2,
      total_collected: 3000,
      system_commission: 150,
      teacher_payout: 2850,
    },
  ],
}

const emptyPreview = {
  month: 1,
  year: 2026,
  commission_percentage: 5,
  totals: {
    total_collected: 0,
    system_commission: 0,
    teacher_payout: 0,
  },
  teachers: [],
  classes: [],
}

afterEach(() => {
  cleanup()
  clearResponseCache()
  vi.unstubAllGlobals()
})

test('renders Preview label, totals, teacher breakdown, and class breakdown', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(samplePreview))
  vi.stubGlobal('fetch', fetch)

  render(<TeacherSummary period="2026-12" />)
  expect(await screen.findByText('Preview')).toBeTruthy()
  expect(screen.getAllByText('Alice Teacher').length).toBe(2)
  expect(screen.getByText('Maths A')).toBeTruthy()
  expect(screen.getByText('Maths')).toBeTruthy()
  expect(screen.getByText('2')).toBeTruthy()
  expect(screen.getAllByText('LKR 3,000.00').length).toBe(3)
  expect(screen.getAllByText('LKR 150.00').length).toBe(3)
  expect(screen.getAllByText('LKR 2,850.00').length).toBe(3)
  expect(fetch).toHaveBeenCalledWith(
    '/api/fees/teacher-summary/?month=12&year=2026',
    expect.objectContaining({ credentials: 'include' }),
  )
})

test('reloads uncached preview data when the parent period prop changes', async () => {
  const janPreview = {
    ...samplePreview,
    month: 1,
    year: 2027,
    totals: { total_collected: 6000, system_commission: 300, teacher_payout: 5700 },
    teachers: [{ ...samplePreview.teachers[0], total_collected: 6000, system_commission: 300, teacher_payout: 5700 }],
    classes: [{ ...samplePreview.classes[0], total_collected: 6000, system_commission: 300, teacher_payout: 5700 }],
  }
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json(samplePreview))
    .mockResolvedValueOnce(Response.json(janPreview))
    .mockResolvedValueOnce(Response.json(samplePreview))
  vi.stubGlobal('fetch', fetch)

  const { rerender } = render(<TeacherSummary period="2026-12" />)
  expect(await screen.findAllByText('LKR 3,000.00')).toHaveLength(3)

  rerender(<TeacherSummary period="2027-01" />)
  expect(await screen.findAllByText('LKR 6,000.00')).toHaveLength(3)
  expect(fetch).toHaveBeenNthCalledWith(
    2,
    '/api/fees/teacher-summary/?month=1&year=2027',
    expect.objectContaining({ credentials: 'include' }),
  )

  // Returning to the earlier period must bypass cache via freshGet.
  rerender(<TeacherSummary period="2026-12" />)
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3))
  expect(fetch).toHaveBeenNthCalledWith(
    3,
    '/api/fees/teacher-summary/?month=12&year=2026',
    expect.objectContaining({ credentials: 'include' }),
  )
})

test('shows loading state before the preview resolves', async () => {
  let resolveRequest
  const fetch = vi.fn(() => new Promise(resolve => { resolveRequest = resolve }))
  vi.stubGlobal('fetch', fetch)

  render(<TeacherSummary period="2026-12" />)
  expect(screen.getByText('Loading payout preview…')).toBeTruthy()
  resolveRequest(Response.json(samplePreview))
  expect(await screen.findByText('Preview')).toBeTruthy()
})

test('renders zero totals and empty states when no records exist', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(emptyPreview)))

  render(<TeacherSummary period="2026-01" />)
  expect(await screen.findByText('No payout preview records for this period.')).toBeTruthy()
  expect(screen.getByText('No classes found for this period.')).toBeTruthy()
  expect(screen.getAllByText('LKR 0.00')).toHaveLength(3)
})

test('handles HTTP 403 without exposing restricted report data', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json(samplePreview))
    .mockResolvedValueOnce(
      Response.json({ detail: 'You do not have permission to perform this action.' }, { status: 403 }),
    )
  vi.stubGlobal('fetch', fetch)

  const { rerender } = render(<TeacherSummary period="2026-12" />)
  expect(await screen.findByText('Maths A')).toBeTruthy()

  rerender(<TeacherSummary period="2027-01" />)
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toMatch(/do not have permission/i)
  expect(screen.queryByText('Maths A')).toBeNull()
  expect(screen.queryByText('Alice Teacher')).toBeNull()
  expect(screen.queryByText('LKR 3,000.00')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
})

test('renders error state with retry and recovers on non-403 failure', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ detail: 'Server error.' }, { status: 500 }))
    .mockResolvedValueOnce(Response.json(samplePreview))
  vi.stubGlobal('fetch', fetch)

  const user = userEvent.setup()
  render(<TeacherSummary period="2026-12" />)
  expect(await screen.findByRole('alert')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('Maths A')).toBeTruthy()
})

test('hides December values immediately while January report is loading', async () => {
  let resolveJanuary
  const januaryPromise = new Promise(resolve => { resolveJanuary = resolve })
  const janPreview = {
    ...samplePreview,
    month: 1,
    year: 2027,
    totals: { total_collected: 6000, system_commission: 300, teacher_payout: 5700 },
    teachers: [{
      teacher_id: 9,
      teacher_name: 'Bob Teacher',
      total_collected: 6000,
      system_commission: 300,
      teacher_payout: 5700,
    }],
    classes: [{
      class_id: 8,
      class_name: 'Science B',
      subject: 'Science',
      teacher_id: 9,
      teacher_name: 'Bob Teacher',
      enrolled_students: 4,
      total_collected: 6000,
      system_commission: 300,
      teacher_payout: 5700,
    }],
  }

  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json(samplePreview))
    .mockReturnValueOnce(januaryPromise)
  vi.stubGlobal('fetch', fetch)

  const { rerender } = render(<TeacherSummary period="2026-12" />)
  expect(await screen.findByText('Maths A')).toBeTruthy()
  expect(screen.getAllByText('LKR 3,000.00')).toHaveLength(3)

  rerender(<TeacherSummary period="2027-01" />)
  expect(screen.getByText('Loading payout preview…')).toBeTruthy()
  expect(screen.queryByText('Maths A')).toBeNull()
  expect(screen.queryByText('Alice Teacher')).toBeNull()
  expect(screen.queryByText('LKR 3,000.00')).toBeNull()

  resolveJanuary(Response.json(janPreview))
  expect(await screen.findByText('Science B')).toBeTruthy()
  expect(screen.getAllByText('Bob Teacher')).toHaveLength(2)
  expect(screen.getAllByText('LKR 6,000.00')).toHaveLength(3)
})
