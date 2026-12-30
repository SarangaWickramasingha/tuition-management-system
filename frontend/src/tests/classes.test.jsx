import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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

test('class directory sends grade and day filters with page requests and steps through pages', async () => {
  const firstRows = Array.from({ length: 20 }, (_, index) => ({
    id: index + 1, class_name: `Page One Class ${index + 1}`, grade: 'Grade 10',
    day_of_week: 'Monday', time: '08:00:00', end_time: '09:00:00',
    teacher_name: 'Alice', monthly_fee: '3000.00',
  }))
  const secondRows = [{
    id: 21, class_name: 'Final Grade 10 Class', grade: 'Grade 10',
    day_of_week: 'Monday', time: '18:00:00', end_time: '19:00:00',
    teacher_name: 'Ben', monthly_fee: '3000.00',
  }]
  const user = userEvent.setup()
  const fetchMock = vi.fn((path, options = {}) => {
    if (path.startsWith('/api/classes/')) {
      const url = new URL(path, 'http://localhost')
      if ((!options.method || options.method === 'GET') && url.searchParams.get('page') === '2') {
        return Promise.resolve(Response.json({ count: 21, next: null, previous: null, results: secondRows }))
      }
      return Promise.resolve(Response.json({ count: 21, next: '/api/classes/?page=2&page_size=20', previous: null, results: firstRows }))
    }
    return Promise.resolve(Response.json([{ id: 1, name: 'Alice' }]))
  })
  vi.stubGlobal('fetch', fetchMock)

  render(<MemoryRouter><Classes notify={vi.fn()} reload={vi.fn()} /></MemoryRouter>)
  await screen.findByText('Page One Class 1')
  await user.selectOptions(screen.getByLabelText('Grade'), 'Grade 10')
  await user.selectOptions(screen.getByLabelText('Day'), 'Monday')

  expect((await screen.findByRole('heading', { name: 'Class schedule' })).parentElement.textContent).toContain('21 records')
  expect(fetchMock.mock.calls.some(([path]) => path.includes('grade=Grade+10') && path.includes('day=Monday'))).toBe(true)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Next' }).disabled).toBe(false))
  await user.click(screen.getByRole('button', { name: 'Next' }))
  await waitFor(() => expect(fetchMock.mock.calls.some(([path]) => path.includes('page=2'))).toBe(true))
  expect(await screen.findByText('Final Grade 10 Class')).toBeTruthy()
})
