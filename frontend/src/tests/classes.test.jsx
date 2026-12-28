import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Classes from '../features/classes/Classes'
import { clearResponseCache } from '../api/cache'

afterEach(() => {
  cleanup()
  clearResponseCache()
})

test('class directory lists each returned class by name and shows the matching count', async () => {
  const rows = [
    { id: 1, class_name: 'Crossing Maths', grade: 'Grade 10', day_of_week: 'Monday', time: '20:45:00', end_time: '21:15:00', teacher_name: 'Alice', monthly_fee: '3000.00' },
    { id: 2, class_name: 'Overlap A', grade: 'Grade 9', day_of_week: 'Monday', time: '17:00:00', end_time: '18:30:00', teacher_name: 'Ben', monthly_fee: '2500.00' },
    { id: 3, class_name: 'Overlap B', grade: 'Grade 8', day_of_week: 'Monday', time: '17:30:00', end_time: '19:00:00', teacher_name: 'Cara', monthly_fee: '2500.00' },
    { id: 4, class_name: 'Start Only', grade: 'Grade 11', day_of_week: 'Tuesday', time: '15:00:00', end_time: null, teacher_name: 'Dan', monthly_fee: '2000.00' },
  ]
  vi.stubGlobal('fetch', vi.fn(path =>
    path === '/api/teachers/'
      ? Promise.resolve(Response.json([{ id: 1, name: 'Alice' }]))
      : Promise.resolve(Response.json(rows)),
  ))

  render(<MemoryRouter><Classes notify={vi.fn()} reload={vi.fn()} /></MemoryRouter>)
  const heading = await screen.findByRole('heading', { name: 'Class schedule' })
  expect(heading.parentElement.textContent).toContain(`${rows.length} records`)

  const groups = document.querySelectorAll('.class-day-group')
  expect(groups.length).toBe(2)
  for (const row of rows) {
    const group = [...groups].find(section => within(section).queryByText(row.class_name))
    expect(group).toBeTruthy()
    expect(within(group).getByText(row.class_name)).toBeTruthy()
  }
  expect(screen.getByText('20:45–21:15')).toBeTruthy()
  expect(screen.getByText('15:00')).toBeTruthy()
})
