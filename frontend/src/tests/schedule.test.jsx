import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import Dashboard from '../features/dashboard/Dashboard'
import Schedule, { overlapGroups, sortByStart, weekDays } from '../features/dashboard/Schedule'
import { clearResponseCache } from '../api/cache'
import { colomboDateLabel, colomboWeekday } from '../utils/formatters'

const office = { id: 1, username: 'office', permissions: ['office', 'classes.read'], teacher_id: null }
const today = colomboWeekday()

function makeClass(id, day, class_name, grade, time, end_time, teacher_name) {
  return { id, class_name, grade, day_of_week: day, time, end_time, teacher_name, monthly_fee: '2000.00' }
}

const mondayClasses = [
  makeClass(1, 'Monday', 'Dawn Maths', 'Grade 10', '06:30:00', '07:30:00', 'Alice'),
  makeClass(2, 'Monday', 'Late Science', 'Grade 11', '21:30:00', '22:30:00', 'Ben'),
  makeClass(3, 'Monday', 'Start Only', 'Grade 9', '15:00:00', null, 'Cara'),
  makeClass(4, 'Monday', 'Overlap A', 'Grade 10', '17:00:00', '18:30:00', 'Dan'),
  makeClass(5, 'Monday', 'Overlap B', 'Grade 8', '17:30:00', '19:00:00', 'Eve'),
]
const tuesdayClass = makeClass(6, 'Tuesday', 'Tuesday Class', 'Grade 10', '09:00:00', '10:00:00', 'Alice')
const todayClasses = mondayClasses.map((item, index) => ({ ...item, id: 10 + index, day_of_week: today }))
// Keep the two other days distinct even when the suite runs on Monday or Tuesday.
const [otherDay, singleDay] = weekDays.filter(day => day !== today)
const allClasses = [
  ...mondayClasses.map(item => ({ ...item, day_of_week: otherDay })),
  { ...tuesdayClass, day_of_week: singleDay },
  ...todayClasses,
]

const dashboardData = {
  total_students: 2, total_teachers: 3, total_classes: 6,
  paid_fees_count: 1, unpaid_fees_count: 1, total_fees_count: 2,
  paid_amount: '3000.00', unpaid_amount: '2000.00', unpaid_fees: [],
}

function collectionText() {
  return screen.getByRole('heading', { name: 'Fee collection' }).closest('section').textContent
}

function dashboardFetch(options = {}) {
  return vi.fn((path) => {
    if (path === '/api/dashboard/') return Promise.resolve(Response.json(dashboardData))
    if (path.startsWith('/api/classes/')) {
      if (options.failSchedule) return Promise.resolve(Response.json({ detail: 'Schedule unavailable.' }, { status: 503 }))
      const day = new URL(path, 'http://localhost').searchParams.get('day')
      return Promise.resolve(Response.json(day === today ? todayClasses : day ? allClasses.filter(item => item.day_of_week === day) : allClasses))
    }
    return Promise.resolve(Response.json([]))
  })
}

afterEach(() => {
  cleanup()
  clearResponseCache()
})

test('sortByStart and overlapGroups keep stable time order and separate overlaps', () => {
  expect(sortByStart(mondayClasses).map(row => row.id)).toEqual([1, 3, 4, 5, 2])
  const groups = overlapGroups(mondayClasses)
  expect(groups.map(group => ({ overlap: group.overlap, lanes: group.lanes, names: group.items.map(item => item.class_name) }))).toEqual([
    { overlap: false, lanes: 1, names: ['Dawn Maths'] },
    { overlap: false, lanes: 1, names: ['Start Only'] },
    { overlap: true, lanes: 2, names: ['Overlap A', 'Overlap B'] },
    { overlap: false, lanes: 1, names: ['Late Science'] },
  ])
})

test('Today shows early, late and start-only classes with teacher and grade but no invented end', () => {
  render(<Schedule classes={mondayClasses} today="Monday" view="today" />)
  const section = screen.getByRole('region', { name: 'Class schedule' })
  expect(within(section).getByText('Dawn Maths')).toBeTruthy()
  expect(within(section).getByText('Late Science')).toBeTruthy()
  expect(within(section).getByText('06:30–07:30')).toBeTruthy()
  expect(within(section).getByText('21:30–22:30')).toBeTruthy()
  expect(within(section).getByText('15:00')).toBeTruthy()
  expect(within(section).queryByText(/15:00–/)).toBeNull()
  expect(within(section).getByText('Grade 9')).toBeTruthy()
  expect(within(section).getByText('Cara')).toBeTruthy()
})

test('Week includes all seven days and shows overlapping classes separately', () => {
  render(<Schedule classes={[...mondayClasses, tuesdayClass]} today="Monday" view="week" />)
  const section = screen.getByRole('region', { name: 'Class schedule' })
  expect(within(section).getByRole('heading', { name: 'Sunday' })).toBeTruthy()
  expect(within(section).getByText('Overlap A')).toBeTruthy()
  expect(within(section).getByText('Overlap B')).toBeTruthy()
  expect(within(section).getByText('17:00–18:30')).toBeTruthy()
  expect(within(section).getByText('17:30–19:00')).toBeTruthy()
  expect(within(section).getByText('Overlapping classes')).toBeTruthy()
  expect(within(section).getByText('Tuesday Class')).toBeTruthy()
})

test('Schedule failure offers Retry without claiming an empty timetable', async () => {
  const onRetry = vi.fn()
  render(<Schedule classes={null} error="Schedule unavailable." onRetry={onRetry} today="Monday" view="today" />)
  expect(screen.getByRole('alert').textContent).toMatch(/Schedule unavailable/)
  expect(screen.queryByText(/No classes scheduled/)).toBeNull()
  await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }))
  expect(onRetry).toHaveBeenCalledTimes(1)
})

test('Dashboard requests Today in Asia/Colombo, switches to Week and includes all times', async () => {
  const fetch = dashboardFetch()
  vi.stubGlobal('fetch', fetch)
  render(<MemoryRouter initialEntries={['/']}><Dashboard notify={vi.fn()} /></MemoryRouter>)
  const user = userEvent.setup()

  await screen.findByRole('heading', { name: 'Today’s classes' })
  expect(collectionText()).toMatch(/1 of 2 recorded fees paid/)
  expect(collectionText()).toMatch(/LKR 2,000.00 outstanding/)
  expect(fetch.mock.calls.map(([path]) => path)).toContain(`/api/classes/?day=${encodeURIComponent(today)}`)
  expect(screen.getByText('5 classes')).toBeTruthy()
  expect(screen.getByText('06:30–07:30')).toBeTruthy()
  expect(screen.getByText('21:30–22:30')).toBeTruthy()
  expect(screen.getByText('15:00')).toBeTruthy()
  expect(screen.queryByText(/15:00–/)).toBeNull()
  expect(colomboDateLabel()).toMatch(/202/)

  await user.click(screen.getByRole('button', { name: 'Week' }))
  expect(await screen.findByRole('heading', { name: 'Weekly class schedule' })).toBeTruthy()
  expect(fetch.mock.calls.map(([path]) => path)).toContain('/api/classes/')
  expect(screen.getByText('11 classes')).toBeTruthy()
  expect(screen.getAllByText('Overlapping classes').length).toBe(2)
})

test('a failed schedule request leaves dashboard figures usable and retries cleanly', async () => {
  const fetch = dashboardFetch({ failSchedule: true })
  vi.stubGlobal('fetch', fetch)
  render(<MemoryRouter initialEntries={['/']}><Dashboard notify={vi.fn()} /></MemoryRouter>)

  await screen.findByRole('alert')
  expect(collectionText()).toMatch(/1 of 2 recorded fees paid/)
  expect(collectionText()).toMatch(/LKR 2,000.00 outstanding/)
  expect(screen.queryByText(/No classes scheduled/)).toBeNull()

  fetch.mockImplementation(path => path.startsWith('/api/classes/')
    ? Promise.resolve(Response.json(todayClasses))
    : Promise.resolve(Response.json(dashboardData)))
  await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByRole('heading', { name: 'Today’s classes' })).toBeTruthy()
  expect(screen.getByText('5 classes')).toBeTruthy()
})

test('simultaneous classes and a class crossing the old 21:00 boundary are all shown with exact counts', () => {
  const boundaryClasses = [
    makeClass(30, 'Monday', 'Crossing Maths', 'Grade 10', '20:45:00', '21:15:00', 'Alice'),
    makeClass(31, 'Monday', 'Late Science', 'Grade 11', '21:30:00', '22:30:00', 'Ben'),
    makeClass(32, 'Monday', 'Overlap A', 'Grade 9', '17:00:00', '18:30:00', 'Cara'),
    makeClass(33, 'Monday', 'Overlap B', 'Grade 8', '17:30:00', '19:00:00', 'Dan'),
    makeClass(34, 'Tuesday', 'Tuesday Class', 'Grade 10', '09:00:00', '10:00:00', 'Eve'),
  ]

  const { rerender } = render(<Schedule classes={boundaryClasses} today="Monday" view="today" />)
  let section = screen.getByRole('region', { name: 'Class schedule' })
  expect(screen.getByText('4 classes')).toBeTruthy()
  expect(within(section).getByText('20:45–21:15')).toBeTruthy()
  expect(within(section).getByText('21:30–22:30')).toBeTruthy()
  expect(within(section).getByText('Overlapping classes')).toBeTruthy()
  for (const item of boundaryClasses.filter(row => row.day_of_week === 'Monday')) {
    expect(within(section).getByText(item.class_name)).toBeTruthy()
  }

  rerender(<Schedule classes={boundaryClasses} today="Monday" view="week" />)
  section = screen.getByRole('region', { name: 'Class schedule' })
  expect(screen.getByText('5 classes')).toBeTruthy()
  for (const item of boundaryClasses) {
    expect(within(section).getByText(item.class_name)).toBeTruthy()
  }
})

test('an early lesson and its teacher are visible text, with keyboard order and phone styles intact', async () => {
  const user = userEvent.setup()
  const onViewChange = vi.fn()
  render(<Schedule classes={mondayClasses} today="Monday" view="today" onViewChange={onViewChange} />)

  const lesson = screen.getByText('Dawn Maths').closest('.calendar-class')
  expect(lesson.textContent).toContain('06:30–07:30')
  expect(lesson.textContent).toContain('Dawn Maths')
  expect(within(lesson).getByText('Alice').tagName).toBe('SMALL')

  const controls = screen.getByRole('group', { name: 'Schedule view' })
  await user.tab()
  expect(controls.contains(document.activeElement)).toBe(true)
  expect(document.activeElement.textContent).toBe('Today')
  await user.tab()
  expect(document.activeElement.textContent).toBe('Week')
  await user.keyboard('{Enter}')
  expect(onViewChange).toHaveBeenCalledWith('week')

  const css = readFileSync(resolve(process.cwd(), 'src/styles/app.css'), 'utf8').replace(/\s+/g, ' ')
  expect(css).toMatch(/@media\(max-width:767px\) \{ \.week-columns \{ display: grid; grid-template-columns: 1fr; min-width: 0/)
  expect(css).toContain('@media(max-width:380px)')
  expect(css).toContain('@media(prefers-reduced-motion:reduce)')
})
