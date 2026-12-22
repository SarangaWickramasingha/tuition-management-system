import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { createCharge, getFee } from '../features/fees/feeApi'

vi.mock('../api/client.js', () => ({
  request: vi.fn(),
  freshGet: vi.fn(),
}))

import { freshGet, request } from '../api/client.js'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

test('createCharge sends numeric IDs, selected period, editable amount and Unpaid status', async () => {
  request.mockResolvedValue({ id: 41 })
  await createCharge({ id: '7' }, { id: '3' }, '2026-12', '2750.50')
  expect(request).toHaveBeenCalledWith('/fees/', {
    method: 'POST',
    body: JSON.stringify({
      student: 7, tuition_class: 3, year: 2026, month: 12,
      amount: '2750.50', status: 'Unpaid',
    }),
  })
})

test('getFee loads current detail through freshGet with the fee ID', async () => {
  freshGet.mockResolvedValue({ id: 41, amount: '3000.00' })
  await expect(getFee(41)).resolves.toMatchObject({ id: 41 })
  expect(freshGet).toHaveBeenCalledWith('/fees/41/')
})


