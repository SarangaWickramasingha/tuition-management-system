import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { clearResponseCache } from '../api/cache'
import Students from '../features/students/Students'
import { buildStudentPatch, studentChanges } from '../features/students/studentApi'

const classesFixture = [
  { id: 3, class_name: 'Maths 10', grade: 'Grade 10', teacher_name: 'Ishara' },
  { id: 4, class_name: 'Science 10', grade: 'Grade 10', teacher_name: 'Ravi' },
  { id: 5, class_name: 'Maths 11', grade: 'Grade 11', teacher_name: 'Ishara' },
]

const studentsFixture = [
  {
    id: 7,
    student_id: 'ST07',
    full_name: 'Nethmi Perera',
    grade: 'Grade 10',
    parent_phone: '0770000002',
    address: '12 Lake Road',
    joined_date: '2026-12-21',
    classes: [3, 4],
    class_names: ['Maths 10 - Grade 10', 'Science 10 - Grade 10'],
  },
]

function stubStudentsFetch(handlers = {}) {
  const fetchMock = vi.fn(async (url, options = {}) => {
    const method = (options.method || 'GET').toUpperCase()
    if (method === 'GET' && url === '/api/students/') {
      return Response.json(handlers.students ?? studentsFixture)
    }
    if (method === 'GET' && url === '/api/classes/') {
      return Response.json(handlers.classes ?? classesFixture)
    }
    if (handlers.onMutation) {
      return handlers.onMutation(url, options)
    }
    return Response.json({}, { status: 200 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => {
  cleanup()
  clearResponseCache()
  vi.unstubAllGlobals()
})

test('studentChanges omits classes when selection is unchanged and deduplicates numeric IDs when changed', () => {
  expect(studentChanges({ full_name: 'Updated Name', classes: [99] }, false, [3, 4])).toEqual({
    full_name: 'Updated Name',
  })
  expect(studentChanges({ grade: 'Grade 11' }, true, [])).toEqual({
    grade: 'Grade 11',
    classes: [],
  })
  expect(studentChanges({}, true, ['3', 3, 4])).toEqual({
    classes: [3, 4],
  })
})

test('buildStudentPatch sends only changed fields and preserves classes when omitted', () => {
  const initial = studentsFixture[0]
  const unchanged = {
    student_id: 'ST07',
    full_name: 'Nethmi Perera',
    grade: 'Grade 10',
    parent_phone: '0770000002',
    address: '12 Lake Road',
  }
  expect(buildStudentPatch(initial, { ...unchanged, full_name: '  Nethmi Silva  ' }, [4, 3])).toEqual({
    full_name: 'Nethmi Silva',
  })
  expect(buildStudentPatch(initial, { ...unchanged, grade: 'Grade 11' }, [])).toEqual({
    grade: 'Grade 11',
    classes: [],
  })
})

test('renders student code under name and preserves guardian details and join date', async () => {
  stubStudentsFetch()
  render(<Students notify={vi.fn()} reload={vi.fn()} />)

  const name = await screen.findByText('Nethmi Perera')
  const row = name.closest('tr')
  expect(within(row).getByText('ST07')).toBeTruthy()
  expect(name.closest('td')).toBe(within(row).getByText('ST07').closest('td'))
  expect(within(row).getByText('0770000002')).toBeTruthy()
  expect(within(row).getByText('12 Lake Road')).toBeTruthy()
  expect(within(row).getByText('2026-12-21')).toBeTruthy()
})

test('editing only the student name sends PATCH without classes', async () => {
  const mutations = []
  stubStudentsFetch({
    onMutation: async (url, options) => {
      mutations.push({ url, method: options.method, body: JSON.parse(options.body) })
      return Response.json({ ...studentsFixture[0], full_name: 'Nethmi Silva' })
    },
  })
  const notify = vi.fn()
  const reload = vi.fn()
  const user = userEvent.setup()

  render(<Students notify={notify} reload={reload} />)
  await user.click(await screen.findByRole('button', { name: 'Edit student' }))

  const dialog = screen.getByRole('dialog', { name: 'Edit student' })
  const nameInput = within(dialog).getByLabelText('Full name')
  await user.clear(nameInput)
  await user.type(nameInput, 'Nethmi Silva')
  await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))

  const confirm = screen.getByRole('dialog', { name: 'Confirm changes' })
  await user.click(within(confirm).getByRole('button', { name: 'Save changes' }))

  expect(mutations).toEqual([
    { url: '/api/students/7/', method: 'PATCH', body: { full_name: 'Nethmi Silva' } },
  ])
  expect(notify).toHaveBeenCalledWith('Student updated')
  expect(reload).toHaveBeenCalledTimes(1)
})

test('grade change shows incompatible enrollments, blocks saving until resolved, then sends classes=[]', async () => {
  const mutations = []
  stubStudentsFetch({
    onMutation: async (url, options) => {
      mutations.push({ url, method: options.method, body: JSON.parse(options.body) })
      return Response.json({ ...studentsFixture[0], grade: 'Grade 11', classes: [], class_names: [] })
    },
  })
  const user = userEvent.setup()

  render(<Students notify={vi.fn()} reload={vi.fn()} />)
  await user.click(await screen.findByRole('button', { name: 'Edit student' }))

  const dialog = screen.getByRole('dialog', { name: 'Edit student' })
  await user.selectOptions(within(dialog).getByLabelText('Grade'), 'Grade 11')

  // Incompatible classes remain selected and are flagged for explicit resolution.
  expect(within(dialog).getByText(/Incompatible classes for Grade 11/i)).toBeTruthy()
  expect(within(dialog).getByRole('checkbox', { name: /Maths 10/i }).checked).toBe(true)
  expect(within(dialog).getByRole('checkbox', { name: /Science 10/i }).checked).toBe(true)

  // Attempting to save before resolving blocks submission.
  await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
  expect(within(dialog).getByText('Resolve classes outside this grade.')).toBeTruthy()
  expect(mutations).toEqual([])

  // Explicitly remove incompatible classes and confirm save.
  await user.click(within(dialog).getByRole('button', { name: 'Remove incompatible classes' }))
  await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
  const confirm = screen.getByRole('dialog', { name: 'Confirm changes' })
  await user.click(within(confirm).getByRole('button', { name: 'Save changes' }))

  expect(mutations).toEqual([
    { url: '/api/students/7/', method: 'PATCH', body: { grade: 'Grade 11', classes: [] } },
  ])
})

test('registering with a duplicate case-insensitive code shows inline error and keeps form open', async () => {
  stubStudentsFetch({
    onMutation: async () => Response.json(
      { student_id: ['A student with this ID already exists.'] },
      { status: 400 },
    ),
  })
  const user = userEvent.setup()

  render(<Students notify={vi.fn()} reload={vi.fn()} />)
  await screen.findByText('Nethmi Perera')
  await user.click(screen.getByRole('button', { name: 'Register student' }))

  const dialog = screen.getByRole('dialog', { name: 'Register student' })
  await user.type(within(dialog).getByLabelText('Student ID'), 'st07')
  await user.type(within(dialog).getByLabelText('Full name'), 'Another Student')
  await user.selectOptions(within(dialog).getByLabelText('Grade'), 'Grade 10')
  await user.type(within(dialog).getByLabelText('Guardian phone'), '0770000099')
  await user.click(within(dialog).getByRole('button', { name: 'Continue' }))

  const confirm = screen.getByRole('dialog', { name: 'Confirm changes' })
  await user.click(within(confirm).getByRole('button', { name: 'Confirm and save' }))

  expect(await within(dialog).findByText('A student with this ID already exists.')).toBeTruthy()
  const codeInput = within(dialog).getByLabelText(/^Student ID/)
  expect(codeInput.value).toBe('st07')
  expect(codeInput.getAttribute('aria-invalid')).toBe('true')
})

test('filtered empty state offers Clear filters and restores students', async () => {
  stubStudentsFetch()
  const user = userEvent.setup()

  render(<Students notify={vi.fn()} reload={vi.fn()} />)
  await screen.findByText('Nethmi Perera')
  await user.type(screen.getByPlaceholderText('Search students'), 'Nobody')

  expect(screen.getByText('No students match these filters.')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(screen.getByText('Nethmi Perera')).toBeTruthy()
})
