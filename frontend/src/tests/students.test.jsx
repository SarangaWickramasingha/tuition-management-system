import { afterEach, expect, test, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { clearResponseCache } from '../api/cache'
import { Dialog, isTopDialog, registerDialog } from '../components/Dialog'
import { MobileRecord } from '../components/MobileRecord'
import { RecordForm } from '../components/RecordForm'
import FeeHistory from '../features/students/FeeHistory'
import Students from '../features/students/Students'
import { buildStudentPatch, loadStudentHistory, studentChanges } from '../features/students/studentApi'
import { normalizePageData, usePagedList } from '../hooks/usePagedList'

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

function makePagedResponse(items, page = 1, pageSize = 20) {
  const start = (page - 1) * pageSize
  const slice = items.slice(start, start + pageSize)
  return {
    count: items.length,
    next: start + pageSize < items.length ? `/api/students/?page=${page + 1}&page_size=${pageSize}` : null,
    previous: page > 1 ? `/api/students/?page=${page - 1}&page_size=${pageSize}` : null,
    results: slice,
  }
}

function stubStudentsFetch(handlers = {}) {
  const fetchMock = vi.fn(async (url, options = {}) => {
    const method = (options.method || 'GET').toUpperCase()
    if (method === 'GET' && url.startsWith('/api/students/')) {
      if (handlers.onStudentsGet) return handlers.onStudentsGet(url, options)
      const parsed = new URL(url, 'http://localhost')
      const search = (parsed.searchParams.get('search') || '').trim().toLowerCase()
      const grade = parsed.searchParams.get('grade') || ''
      const page = Number(parsed.searchParams.get('page') || 1)
      const pageSize = Number(parsed.searchParams.get('page_size') || 20)
      const all = (handlers.students ?? studentsFixture).filter(item => (
        (!grade || item.grade === grade) &&
        (!search || `${item.full_name} ${item.student_id}`.toLowerCase().includes(search))
      ))
      if (page > 1 && (page - 1) * pageSize >= all.length) {
        return Response.json({ detail: 'Invalid page.' }, { status: 404 })
      }
      return Response.json(makePagedResponse(all, page, pageSize))
    }
    if (method === 'GET' && url.startsWith('/api/classes/')) {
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

test('normalizePageData wraps unpaged arrays without inventing fee totals', () => {
  const normalized = normalizePageData([{ id: 1 }])
  expect(normalized).toEqual({ count: 1, results: [{ id: 1 }], next: null, previous: null })
  expect('total_amount' in normalized).toBe(false)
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

  expect(within(dialog).getByText(/Incompatible classes for Grade 11/i)).toBeTruthy()
  expect(within(dialog).getByRole('checkbox', { name: /Maths 10/i }).checked).toBe(true)
  expect(within(dialog).getByRole('checkbox', { name: /Science 10/i }).checked).toBe(true)

  await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
  expect(within(dialog).getByText('Resolve classes outside this grade.')).toBeTruthy()
  expect(mutations).toEqual([])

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

  expect(await screen.findByText('No students match these filters.')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(await screen.findByText('Nethmi Perera')).toBeTruthy()
})

test('paginates 55 students into 20, 20, and 15 rows and resets to page 1 on grade filter change', async () => {
  const manyStudents = Array.from({ length: 55 }, (_, index) => ({
    id: index + 1,
    student_id: `ST${String(index + 1).padStart(3, '0')}`,
    full_name: `Student ${String(index + 1).padStart(3, '0')}`,
    grade: index === 54 ? 'Grade 11' : 'Grade 10',
    parent_phone: `077000${String(index + 1).padStart(4, '0')}`,
    address: '',
    joined_date: '2026-12-21',
    classes: [],
    class_names: [],
  }))
  const fetchMock = stubStudentsFetch({ students: manyStudents })
  const user = userEvent.setup()

  render(<Students notify={vi.fn()} reload={vi.fn()} />)
  expect(await screen.findByText('Student 001')).toBeTruthy()
  expect(screen.getByText('Showing 1–20 of 55 · Page 1 of 3')).toBeTruthy()
  expect(screen.getAllByRole('row')).toHaveLength(21)

  await user.click(screen.getByRole('button', { name: 'Next' }))
  expect(await screen.findByText('Student 021')).toBeTruthy()
  expect(screen.getByText('Showing 21–40 of 55 · Page 2 of 3')).toBeTruthy()
  expect(screen.getAllByRole('row')).toHaveLength(21)

  await user.click(screen.getByRole('button', { name: 'Next' }))
  expect(await screen.findByText('Student 041')).toBeTruthy()
  expect(screen.getByText('Showing 41–55 of 55 · Page 3 of 3')).toBeTruthy()
  expect(screen.getAllByRole('row')).toHaveLength(16)
  expect(screen.getByRole('button', { name: 'Next' }).disabled).toBe(true)

  // Changing grade resets straight to page 1 without requesting page 3 for Grade 11.
  await user.selectOptions(screen.getByLabelText('Grade'), 'Grade 11')
  expect(await screen.findByText('Student 055')).toBeTruthy()
  const studentUrls = fetchMock.mock.calls.map(([url]) => url).filter(url => url.startsWith('/api/students/'))
  expect(studentUrls).toContain('/api/students/?grade=Grade+11&page=1&page_size=20')
  expect(studentUrls.some(url => url.includes('Grade+11') && url.includes('page=3'))).toBe(false)
})

test('reversed search replies keep only the latest search visible', async () => {
  let resolveAlpha
  let resolveBeta
  stubStudentsFetch({
    onStudentsGet: url => {
      if (url.includes('search=Alpha')) {
        return new Promise(resolve => { resolveAlpha = resolve })
      }
      if (url.includes('search=Beta')) {
        return new Promise(resolve => { resolveBeta = resolve })
      }
      return Promise.resolve(Response.json(makePagedResponse(studentsFixture, 1, 20)))
    },
  })
  const user = userEvent.setup()

  render(<Students notify={vi.fn()} reload={vi.fn()} />)
  await screen.findByText('Nethmi Perera')

  const input = screen.getByPlaceholderText('Search students')
  await user.type(input, 'Alpha')
  await waitFor(() => expect(resolveAlpha).toBeTypeOf('function'))

  await user.clear(input)
  await user.type(input, 'Beta')
  await waitFor(() => expect(resolveBeta).toBeTypeOf('function'))

  // Resolve newer Beta query first, then older Alpha query after.
  await act(async () => {
    resolveBeta(Response.json(makePagedResponse([
      { ...studentsFixture[0], id: 22, student_id: 'ST22', full_name: 'Beta Student' },
    ])))
  })
  expect(await screen.findByText('Beta Student')).toBeTruthy()

  await act(async () => {
    resolveAlpha(Response.json(makePagedResponse([
      { ...studentsFixture[0], id: 21, student_id: 'ST21', full_name: 'Alpha Student' },
    ])))
  })
  expect(screen.getByText('Beta Student')).toBeTruthy()
  expect(screen.queryByText('Alpha Student')).toBeNull()
})

test('usePagedList handles explicit fresh reload, cache updates, stale subscriptions, and 404 page step-back', async () => {
  let fetchCount = 0
  const fetchMock = vi.fn(async url => {
    fetchCount += 1
    if (url === '/api/students/?page=2&page_size=20') {
      if (fetchCount > 2) return Response.json({ detail: 'Invalid page.' }, { status: 404 })
      return Response.json({ count: 21, next: null, previous: 'p1', results: [{ id: 21, full_name: 'Last On Page 2' }] })
    }
    return Response.json({ count: 20, next: null, previous: null, results: [{ id: 1, full_name: `Fetch ${fetchCount}` }] })
  })
  vi.stubGlobal('fetch', fetchMock)

  function Harness({ grade = 'All' }) {
    const { data, page, setPage, reload } = usePagedList('/students/', { grade }, 20)
    return <div>
      <span data-testid="page">{page}</span>
      <span data-testid="first">{data?.results?.[0]?.full_name || 'none'}</span>
      <button type="button" onClick={() => setPage(2)}>Go page 2</button>
      <button type="button" onClick={reload}>Reload</button>
    </div>
  }

  const user = userEvent.setup()
  const { rerender } = render(<Harness />)
  expect(await screen.findByText('Fetch 1')).toBeTruthy()

  // Explicit reload calls freshGet even though page 1 is warm in cache.
  await user.click(screen.getByRole('button', { name: 'Reload' }))
  expect(await screen.findByText('Fetch 2')).toBeTruthy()

  // Exact-key cache event updates the active view; mismatched key is ignored.
  await act(async () => {
    window.dispatchEvent(new CustomEvent('api-cache-update', {
      detail: { key: '/students/?page=1&page_size=20', data: { count: 1, next: null, previous: null, results: [{ id: 1, full_name: 'Cache Updated' }] } },
    }))
  })
  expect(screen.getByText('Cache Updated')).toBeTruthy()

  // Move to page 2 -> 404 triggers automatic step-back to page 1.
  await user.click(screen.getByRole('button', { name: 'Go page 2' }))
  await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => u === '/api/students/?page=2&page_size=20')).toBe(true))
  await waitFor(() => expect(screen.getByTestId('page').textContent).toBe('1'))
  expect(screen.getByTestId('first').textContent).toBe('Fetch 1')

  // Switching key cleans up old subscription so updates for the old key are rejected.
  rerender(<Harness grade="Grade 10" />)
  await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => u === '/api/students/?grade=Grade+10&page=1&page_size=20')).toBe(true))
  await act(async () => {
    window.dispatchEvent(new CustomEvent('api-cache-update', {
      detail: { key: '/students/?page=1&page_size=20', data: { count: 1, next: null, previous: null, results: [{ id: 99, full_name: 'Stale Event' }] } },
    }))
  })
  expect(screen.queryByText('Stale Event')).toBeNull()
})

test('loadStudentHistory validates student IDs before fetching fresh history', async () => {
  expect(() => loadStudentHistory(0)).toThrow('Choose a student')
  expect(() => loadStudentHistory('ST07')).toThrow('Choose a student')

  const fetchMock = vi.fn().mockResolvedValueOnce(Response.json([]))
  vi.stubGlobal('fetch', fetchMock)
  const result = await loadStudentHistory(7)
  expect(result).toEqual([])
  expect(fetchMock.mock.calls[0][0]).toBe('/api/students/7/fees/')
})

test('opening Fee history shows saved fees from former enrollments and handles retry', async () => {
  let historyCalls = 0
  stubStudentsFetch({
    students: [
      {
        ...studentsFixture[0],
        classes: [],
        class_names: [],
      },
    ],
    onMutation: async () => Response.json({}),
    onStudentsGet: async url => {
      if (url === '/api/students/7/fees/') {
        historyCalls += 1
        if (historyCalls === 1) {
          return Response.json({ detail: 'Temporary server error.' }, { status: 500 })
        }
        return Response.json([
          {
            id: 41,
            student: 7,
            tuition_class: 3,
            class_name: 'Maths 10',
            month: 12,
            year: 2026,
            amount: '3000.00',
            status: 'Paid',
            paid_date: '2026-12-21',
          },
        ])
      }
      return Response.json(makePagedResponse([{ ...studentsFixture[0], classes: [], class_names: [] }], 1, 20))
    },
  })
  const user = userEvent.setup()

  render(<Students notify={vi.fn()} reload={vi.fn()} />)
  await screen.findByText('Nethmi Perera')
  await user.click(screen.getByRole('button', { name: 'Fee history' }))

  const dialog = screen.getByRole('dialog', { name: 'Fee history' })
  expect(await within(dialog).findByRole('alert')).toBeTruthy()
  expect(within(dialog).queryByText(/No saved fees/i)).toBeNull()

  await user.click(within(dialog).getByRole('button', { name: 'Retry' }))
  expect(await within(dialog).findByText('Maths 10')).toBeTruthy()
  expect(within(dialog).getByText('Former enrollment')).toBeTruthy()
  expect(within(dialog).getByText('Dec 2026')).toBeTruthy()
  expect(within(dialog).getByText('LKR 3,000.00')).toBeTruthy()
  expect(within(dialog).getByText('Paid')).toBeTruthy()
  expect(within(dialog).getByText('2026-12-21')).toBeTruthy()
})

test('switching students in FeeHistory discards the earlier pending response', async () => {
  let resolveFirst
  let resolveSecond
  const fetchMock = vi.fn(url => {
    if (url === '/api/students/7/fees/') {
      return new Promise(resolve => { resolveFirst = resolve })
    }
    if (url === '/api/students/8/fees/') {
      return new Promise(resolve => { resolveSecond = resolve })
    }
    return Promise.resolve(Response.json([]))
  })
  vi.stubGlobal('fetch', fetchMock)

  const studentA = studentsFixture[0]
  const studentB = { ...studentsFixture[0], id: 8, student_id: 'ST08', full_name: 'Ayaan Fernando' }

  const { rerender } = render(<FeeHistory student={studentA} onClose={vi.fn()} />)
  await waitFor(() => expect(resolveFirst).toBeTypeOf('function'))

  rerender(<FeeHistory student={studentB} onClose={vi.fn()} />)
  await waitFor(() => expect(resolveSecond).toBeTypeOf('function'))

  await act(async () => {
    resolveSecond(Response.json([
      {
        id: 52,
        student: 8,
        tuition_class: 4,
        class_name: 'Science 10',
        month: 12,
        year: 2026,
        amount: '3200.00',
        status: 'Unpaid',
        paid_date: null,
      },
    ]))
  })
  expect(await screen.findByText('Science 10')).toBeTruthy()

  await act(async () => {
    resolveFirst(Response.json([
      {
        id: 41,
        student: 7,
        tuition_class: 3,
        class_name: 'Maths 10',
        month: 12,
        year: 2026,
        amount: '3000.00',
        status: 'Paid',
        paid_date: '2026-12-21',
      },
    ]))
  })
  expect(screen.getByText('Science 10')).toBeTruthy()
  expect(screen.queryByText('Maths 10')).toBeNull()
})

test('stacked dialogs close only the topmost dialog on Escape and restore focus to the opener', async () => {
  stubStudentsFetch()
  const user = userEvent.setup()

  render(<Students notify={vi.fn()} reload={vi.fn()} />)
  const editButton = await screen.findByRole('button', { name: 'Edit student' })
  await user.click(editButton)

  const editDialog = screen.getByRole('dialog', { name: 'Edit student' })
  await user.click(within(editDialog).getByRole('button', { name: 'Save changes' }))
  expect(screen.getByRole('dialog', { name: 'Confirm changes' })).toBeTruthy()

  // First Escape closes only Confirm changes.
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog', { name: 'Confirm changes' })).toBeNull()
  expect(screen.getByRole('dialog', { name: 'Edit student' })).toBeTruthy()

  // Second Escape closes Edit student and returns focus to Edit student button.
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog', { name: 'Edit student' })).toBeNull()
  expect(document.activeElement).toBe(editButton)
})

test('busy Dialog ignores Escape and MobileRecord renders label-value pairs', async () => {
  const onClose = vi.fn()
  const user = userEvent.setup()

  render(
    <Dialog title="Busy dialog" onClose={onClose} busy>
      <MobileRecord
        title="Nethmi Perera"
        subtitle="ST07"
        fields={[
          ['Grade', 'Grade 10'],
          { label: 'Amount', value: 'LKR 3,000.00' },
        ]}
        action={<button type="button">Open</button>}
      />
    </Dialog>,
  )

  await user.keyboard('{Escape}')
  expect(onClose).not.toHaveBeenCalled()
  expect(screen.getByText('Nethmi Perera')).toBeTruthy()
  expect(screen.getByText('Grade')).toBeTruthy()
  expect(screen.getByText('Grade 10')).toBeTruthy()
  expect(screen.getByText('Amount')).toBeTruthy()
  expect(screen.getByText('LKR 3,000.00')).toBeTruthy()
})

test('RecordForm uses named edit confirmations and forwards to shared topmost Escape stack', async () => {
  const onSave = vi.fn().mockResolvedValue(undefined)
  const onClose = vi.fn()
  const user = userEvent.setup()

  render(
    <RecordForm
      title="Edit teacher"
      initial={{ id: 2, name: 'Ishara Perera' }}
      fields={[{ name: 'name', label: 'Full name', required: true }]}
      onSave={onSave}
      onClose={onClose}
    />,
  )

  const formDialog = screen.getByRole('dialog', { name: 'Edit teacher' })
  await user.click(within(formDialog).getByRole('button', { name: 'Save changes' }))

  const confirmDialog = screen.getByRole('dialog', { name: 'Confirm changes' })
  expect(within(confirmDialog).getByText('Are you sure you want to save changes to Ishara Perera?')).toBeTruthy()
  expect(isTopDialog(confirmDialog)).toBe(true)
  expect(isTopDialog(formDialog)).toBe(false)

  // First Escape closes only the confirmation dialog.
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog', { name: 'Confirm changes' })).toBeNull()
  expect(screen.getByRole('dialog', { name: 'Edit teacher' })).toBeTruthy()
  expect(onClose).not.toHaveBeenCalled()

  // Second Escape closes the parent RecordForm dialog.
  await user.keyboard('{Escape}')
  expect(onClose).toHaveBeenCalledTimes(1)
})

test('deleting a student moves focus to Student directory heading and preserves active filters', async () => {
  let deleted = false
  stubStudentsFetch({
    onStudentsGet: async url => {
      const parsed = new URL(url, 'http://localhost')
      const grade = parsed.searchParams.get('grade') || ''
      const rows = deleted ? [] : studentsFixture.filter(s => !grade || s.grade === grade)
      return Response.json(makePagedResponse(rows, 1, 20))
    },
    onMutation: async (url, options) => {
      if (options.method === 'DELETE' && url === '/api/students/7/') {
        deleted = true
        return new Response(null, { status: 204 })
      }
      return Response.json({})
    },
  })
  const user = userEvent.setup()

  render(<Students notify={vi.fn()} reload={vi.fn()} />)
  await screen.findByText('Nethmi Perera')
  await user.selectOptions(screen.getByLabelText('Grade'), 'Grade 10')
  await screen.findByText('Nethmi Perera')

  await user.click(screen.getByRole('button', { name: 'Edit student' }))
  const editDialog = screen.getByRole('dialog', { name: 'Edit student' })
  await user.click(within(editDialog).getByRole('button', { name: 'Delete' }))
  const confirmDialog = screen.getByRole('dialog', { name: 'Confirm deletion' })
  expect(within(confirmDialog).getByText(/delete Nethmi Perera/i)).toBeTruthy()
  await user.click(within(confirmDialog).getByRole('button', { name: 'Delete record' }))

  expect(await screen.findByText('No students match these filters.')).toBeTruthy()
  expect(screen.getByLabelText('Grade').value).toBe('Grade 10')
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Student directory' }))
})

test('protected 409 deletion keeps Edit student open with Django explanation', async () => {
  stubStudentsFetch({
    onMutation: async () => Response.json(
      { detail: 'This student has saved fee records. Keep the student to preserve their payment history.' },
      { status: 409 },
    ),
  })
  const user = userEvent.setup()

  render(<Students notify={vi.fn()} reload={vi.fn()} />)
  await user.click(await screen.findByRole('button', { name: 'Edit student' }))

  const editDialog = screen.getByRole('dialog', { name: 'Edit student' })
  await user.click(within(editDialog).getByRole('button', { name: 'Delete' }))
  const confirmDialog = screen.getByRole('dialog', { name: 'Confirm deletion' })
  await user.click(within(confirmDialog).getByRole('button', { name: 'Delete record' }))

  expect(await within(editDialog).findByText(/saved fee records/i)).toBeTruthy()
  expect(screen.getByRole('dialog', { name: 'Edit student' })).toBeTruthy()
})

test('phone width (375px) renders labeled MobileRecord student cards instead of a wide table', async () => {
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation(query => ({
    matches: query === '(max-width: 767px)',
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })))
  stubStudentsFetch()

  render(<Students notify={vi.fn()} reload={vi.fn()} />)
  expect(await screen.findByText('Nethmi Perera')).toBeTruthy()
  expect(screen.queryByRole('table')).toBeNull()
  expect(screen.getByText('ST07')).toBeTruthy()
  expect(screen.getByText('Guardian phone')).toBeTruthy()
  expect(screen.getByText('0770000002')).toBeTruthy()
  expect(screen.getByText('Registration date')).toBeTruthy()
  expect(screen.getByText('2026-12-21')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Edit student' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Fee history' })).toBeTruthy()
})

test('registerDialog restores focus to fallback element when opener is removed from DOM', () => {
  const fallback = document.createElement('h2')
  fallback.tabIndex = -1
  const opener = document.createElement('button')
  const panel = document.createElement('section')
  const inside = document.createElement('button')
  panel.appendChild(inside)
  document.body.append(fallback, opener, panel)

  opener.focus()
  const unregister = registerDialog(panel, { current: fallback })
  expect(document.activeElement).toBe(inside)
  expect(isTopDialog(panel)).toBe(true)

  // Simulate row removal before dialog closes (e.g., paid fee or deleted student).
  opener.remove()
  unregister()
  expect(document.activeElement).toBe(fallback)
  expect(isTopDialog(panel)).toBe(false)

  fallback.remove()
  panel.remove()
})
