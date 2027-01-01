import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import Dashboard from '../features/dashboard/Dashboard'
import Fees from '../features/fees/Fees'
import { createCharge, feeFilters, getFee } from '../features/fees/feeApi'

vi.mock('../api/client.js', () => ({
  request: vi.fn(), freshGet: vi.fn(),
  api: {
    classes: Object.assign(vi.fn(async () => []), { getCachedData: () => undefined, cacheKey: () => '/classes/' }),
    dashboard: vi.fn(),
  },
}))
import { api, freshGet, request } from '../api/client.js'

afterEach(() => { cleanup(); vi.clearAllMocks() })

test('createCharge sends numeric IDs, selected period, editable amount and Unpaid status', async () => {
  request.mockResolvedValue({ id: 41 })
  await createCharge({ id: '7' }, { id: '3' }, '2026-12', '2750.50')
  expect(request).toHaveBeenCalledWith('/fees/', {
    method: 'POST',
    body: JSON.stringify({ student: 7, tuition_class: 3, year: 2026, month: 12, amount: '2750.50', status: 'Unpaid' }),
  })
})

test('getFee loads current detail through freshGet with the fee ID', async () => {
  freshGet.mockResolvedValue({ id: 41, amount: '3000.00' })
  await expect(getFee(41)).resolves.toMatchObject({ id: 41 })
  expect(freshGet).toHaveBeenCalledWith('/fees/41/')
})

test('fee filters omit All values and preserve status and inclusive periods', () => {
  expect(feeFilters('Unpaid', '3', '2026-12', '2027-01')).toEqual({
    status: 'Unpaid', class_id: 3, from_period: '2026-12', to_period: '2027-01',
  })
  expect(feeFilters('All', 'All', '', '')).toEqual({})
})

test('fee filters flag a reversed period before a request is built', () => {
  expect(feeFilters('All', 'All', '2027-01', '2026-12')).toBeNull()
})

const unpaid = {
  id: 41, student_name: 'Test Student', student_code: 'ST07', class_name: 'Maths',
  month: 12, year: 2026, amount: '3000.00', status: 'Unpaid',
}

test('cancel returns to the opener and a successful retry focuses Status when the row disappears', async () => {
  const user = userEvent.setup()
  request.mockResolvedValueOnce({ count: 1, results: [unpaid] })
    .mockRejectedValueOnce(new Error('Please retry'))
    .mockResolvedValueOnce({ ...unpaid, status: 'Paid' })
  freshGet.mockResolvedValueOnce({ count: 0, results: [] })
  render(<MemoryRouter initialEntries={['/fees?status=Unpaid']}>
    <Fees account={{ permissions: ['office'] }} notify={vi.fn()} />
  </MemoryRouter>)

  const mark = await screen.findByRole('button', { name: 'Mark paid' })
  await user.click(mark)
  await user.keyboard('{Escape}')
  expect(document.activeElement).toBe(mark)
  await user.click(mark)
  const confirm = screen.getByRole('button', { name: 'Confirm payment' })
  await user.click(confirm)
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Please retry')
  await user.click(confirm)
  await screen.findByText(/No fees match/)
  expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Status' }))
})

test('dashboard moves focus to the refreshed unpaid count after settlement', async () => {
  const user = userEvent.setup()
  const totals = { total_fees_count: 1 }
  api.dashboard.mockResolvedValueOnce({ ...totals, paid_fees_count: 0, paid_amount: 0, unpaid_amount: 3000, unpaid_fees_count: 1, unpaid_fees: [unpaid] })
    .mockResolvedValueOnce({ ...totals, paid_fees_count: 1, paid_amount: 3000, unpaid_amount: 0, unpaid_fees_count: 0, unpaid_fees: [] })
  request.mockResolvedValueOnce({ ...unpaid, status: 'Paid' })
  render(<MemoryRouter><Dashboard notify={vi.fn()} /></MemoryRouter>)
  await user.click(await screen.findByRole('button', { name: 'Mark paid' }))
  await user.click(screen.getByRole('button', { name: 'Confirm payment' }))
  const heading = await screen.findByRole('heading', { name: 'Unpaid fees (0)' })
  await waitFor(() => expect(document.activeElement).toBe(heading))
  expect(screen.getByRole('progressbar', { name: 'Recorded fees paid' }).getAttribute('aria-valuenow')).toBe('100')
})

test('dashboard distinguishes no records from fully collected fees', async () => {
  api.dashboard.mockResolvedValueOnce({
    total_fees_count: 0, paid_fees_count: 0, unpaid_fees_count: 0, paid_amount: 0, unpaid_amount: 0, unpaid_fees: [],
  })
  render(<MemoryRouter><Dashboard notify={vi.fn()} /></MemoryRouter>)
  await screen.findByText('No fees recorded yet.')
  expect(screen.queryByRole('progressbar')).toBeNull()
  expect(screen.queryByText('No recorded fees are outstanding.')).toBeNull()
})
