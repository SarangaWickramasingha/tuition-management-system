import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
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
