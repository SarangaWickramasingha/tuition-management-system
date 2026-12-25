import { afterEach, expect, test, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { createCharge, feeFilters, getFee } from '../features/fees/feeApi'

vi.mock('../api/client.js', () => ({ request: vi.fn(), freshGet: vi.fn() }))
import { freshGet, request } from '../api/client.js'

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
