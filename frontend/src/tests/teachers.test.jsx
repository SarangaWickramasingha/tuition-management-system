import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RecordForm } from '../components/RecordForm'
import Teachers from '../features/teachers/Teachers'
import { clearResponseCache } from '../api/cache'

afterEach(() => {
  cleanup()
  clearResponseCache()
})

test('teacher cards show long names, long subjects and missing counts safely', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json([
    {
      id: 1,
      name: 'Katharina Alexandra von Hohenzollern-Sigmaringen',
      subject: 'Additional Mathematics andScientific Computing for Advanced Secondary Levels',
      email: 'katharina@example.com',
      phone: '+94 77 123 4567',
      joined_date: '2026-12-20',
    },
  ])))

  render(<Teachers notify={vi.fn()} reload={vi.fn()} />)
  const card = (await screen.findByText('Katharina Alexandra von Hohenzollern-Sigmaringen')).closest('article')
  expect(within(card).getByText('Additional Mathematics andScientific Computing for Advanced Secondary Levels')).toBeTruthy()
  expect(within(card).getByText('0 assigned classes')).toBeTruthy()
  expect(within(card).getByText('KA')).toBeTruthy()
})

test('duplicate email errors from the server map to the email field', async () => {
  const user = userEvent.setup()
  const save = vi.fn().mockRejectedValue({
    status: 400,
    payload: { email: ['A teacher with this email address already exists.'] },
  })
  const fields = [
    { name: 'name', label: 'Teacher name', required: true },
    { name: 'subject', label: 'Subject', required: true },
    { name: 'email', label: 'Email', type: 'email', required: true },
    { name: 'phone', label: 'Phone', type: 'tel', required: true },
  ]

  render(<RecordForm title="Add teacher" fields={fields} onSave={save} onClose={vi.fn()} />)
  await user.type(screen.getByLabelText('Teacher name'), 'New Teacher')
  await user.type(screen.getByLabelText('Subject'), 'Physics')
  await user.type(screen.getByLabelText('Email'), 'review@example.com')
  await user.type(screen.getByLabelText('Phone'), '0771234567')
  await user.click(screen.getByRole('button', { name: 'Continue' }))
  await user.click(screen.getByRole('button', { name: 'Confirm and save' }))

  expect(await screen.findByText('A teacher with this email address already exists.')).toBeTruthy()
  expect(screen.getByRole('textbox', { name: /Email/ }).getAttribute('aria-invalid')).toBe('true')
})

test('teacher directory pages with accurate counts and offers reassignment on 409', async () => {
  const user = userEvent.setup()
  const notify = vi.fn()
  const firstRows = Array.from({ length: 20 }, (_, index) => ({
    id: index + 1, name: `Teacher ${String(index + 1).padStart(2, '0')}`, subject: 'Maths',
    email: `teacher${index + 1}@example.com`, phone: '0770000001', joined_date: '2026-12-20',
    class_count: index === 0 ? 2 : 0,
  }))
  const lastRows = [{
    id: 21, name: 'Target Teacher', subject: 'Science',
    email: 'target@example.com', phone: '0770000021', joined_date: '2026-12-20', class_count: 3,
  }]
  const allRows = [...firstRows, ...lastRows]
  let reassignBody = null

  vi.stubGlobal('fetch', vi.fn((path, options = {}) => {
    if (path === '/api/teachers/1/reassign-classes/' && options.method === 'POST') {
      reassignBody = JSON.parse(options.body)
      return Promise.resolve(Response.json({ reassigned: 2, teacher: 21, teacher_name: 'Target Teacher' }))
    }
    if (path === '/api/teachers/1/' && options.method === 'DELETE') {
      return Promise.resolve(Response.json(
        { detail: 'This teacher still has classes. Reassign those classes before deleting the teacher.' },
        { status: 409 },
      ))
    }
    if (path === '/api/teachers/?page=2&page_size=20') {
      return Promise.resolve(Response.json({ count: 21, next: null, previous: '/api/teachers/?page=1&page_size=20', results: lastRows }))
    }
    if (path === '/api/teachers/?page=1&page_size=20') {
      return Promise.resolve(Response.json({ count: 21, next: '/api/teachers/?page=2&page_size=20', previous: null, results: firstRows }))
    }
    return Promise.resolve(Response.json(allRows))
  }))

  render(<Teachers notify={notify} reload={vi.fn()} />)
  expect((await screen.findByRole('heading', { name: 'Teacher directory' })).parentElement.textContent).toContain('21 records')
  expect(within((await screen.findByText('Teacher 01')).closest('article')).getByText('2 assigned classes')).toBeTruthy()

  await user.click(screen.getByRole('button', { name: 'Next' }))
  expect(await screen.findByText('Target Teacher')).toBeTruthy()
  expect(within(screen.getByText('Target Teacher').closest('article')).getByText('3 assigned classes')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Previous' }))

  await user.click((await screen.findByText('Teacher 01')).closest('article').querySelector('.text-action'))
  await user.click(await screen.findByRole('button', { name: 'Delete' }))
  await user.click(screen.getByRole('button', { name: 'Delete record' }))

  expect(await screen.findByText(/This teacher still has classes/)).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Reassign classes' }))
  await user.selectOptions(screen.getByLabelText('Move all classes to'), '21')
  await user.click(screen.getByRole('dialog').querySelector('.primary-button'))
  await waitFor(() => expect(notify).toHaveBeenCalledWith('2 classes reassigned to Target Teacher'))
  expect(reassignBody).toEqual({ teacher: 21 })
  expect(screen.queryByText(/This teacher still has classes/)).toBeNull()
})

test('phone teaching controls meet 44px targets, readable focus and shared theme tokens', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/styles/app.css'), 'utf8').replace(/\s+/g, ' ')
  const tokens = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8')

  expect(css).toMatch(/\.text-action, \.danger-link, \.error-notice button \{ min-height: 44px/)
  expect(css).toMatch(/\.text-action:focus-visible, \.danger-link:focus-visible, \.schedule-switch button:focus-visible, \.error-notice button:focus-visible \{ outline: 3px solid var\(--action-green\)/)
  expect(tokens).toMatch(/--header-bg: #fff/)
  expect(tokens).toMatch(/--action-green: #1f6b3a/)
  expect(tokens).toMatch(/--font-sans:/)
})
