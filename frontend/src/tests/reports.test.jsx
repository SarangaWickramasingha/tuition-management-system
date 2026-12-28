import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import TeacherSummary from '../features/fees/TeacherSummary'
import Settings from '../features/settings/Settings'
import { settingsTimestamp } from '../features/settings/settingsApi'
import { clearResponseCache } from '../api/cache'

const adminAccount = {
  id: 1,
  username: 'admin',
  permissions: ['office', 'classes.read', 'settings', 'reports.all', 'audit.read', 'statements.finalize'],
  teacher_id: null,
}

const teacherAccount = {
  id: 2,
  username: 'alice',
  permissions: ['classes.read', 'reports.own'],
  teacher_id: 2,
}

const samplePreview = {
  month: 12,
  year: 2026,
  commission_percentage: 5,
  totals: {
    total_collected: 3000,
    system_commission: 150,
    teacher_payout: 2850,
  },
  teachers: [
    {
      teacher_id: 2,
      teacher_name: 'Alice Teacher',
      total_collected: 3000,
      system_commission: 150,
      teacher_payout: 2850,
    },
  ],
  classes: [
    {
      class_id: 3,
      class_name: 'Maths A',
      subject: 'Maths',
      teacher_id: 2,
      teacher_name: 'Alice Teacher',
      enrolled_students: 2,
      total_collected: 3000,
      system_commission: 150,
      teacher_payout: 2850,
    },
  ],
}

const sampleStatement = {
  id: 12,
  teacher_id: 2,
  teacher_name: 'Alice Teacher',
  month: 12,
  year: 2026,
  finalized_by: 'admin',
  finalized_at: '2026-12-22T09:30:00+05:30',
  snapshot: {
    teacher_id: 2,
    teacher_name: 'Alice Teacher',
    month: 12,
    year: 2026,
    total_collected: '3000.00',
    system_commission: '150.00',
    teacher_payout: '2850.00',
    commission_percentage: '5.00',
    currency: 'LKR',
    payment_ids: [41],
    classes: [
      {
        class_id: 3,
        class_name: 'Maths A',
        subject: 'Maths',
        teacher_id: 2,
        teacher_name: 'Alice Teacher',
        enrolled_students: 2,
        total_collected: '3000.00',
        system_commission: '150.00',
        teacher_payout: '2850.00',
      },
    ],
  },
  adjustments: [
    {
      id: 6,
      statement: 12,
      amount: '-50.00',
      reason: 'Correction of prior allocation',
      requester: 'admin',
      request_key: 'demo-12-01',
      created_at: '2026-12-23T10:00:00+05:30',
    },
  ],
}

const emptyPreview = {
  month: 1,
  year: 2026,
  commission_percentage: 5,
  totals: { total_collected: 0, system_commission: 0, teacher_payout: 0 },
  teachers: [],
  classes: [],
}

function mockGetRoutes({ preview = samplePreview, statements = [] } = {}) {
  return vi.fn(url => {
    if (url.startsWith('/api/fees/teacher-summary/')) return Promise.resolve(Response.json(preview))
    if (url.startsWith('/api/statements/')) return Promise.resolve(Response.json(statements))
    if (url === '/api/auth/me/') return Promise.resolve(Response.json(adminAccount))
    return Promise.reject(new Error(`Unexpected URL: ${url}`))
  })
}

afterEach(() => {
  cleanup()
  clearResponseCache()
  vi.unstubAllGlobals()
})

test('renders Preview label, totals, teacher breakdown, and class breakdown', async () => {
  const fetch = mockGetRoutes()
  vi.stubGlobal('fetch', fetch)

  render(<TeacherSummary period="2026-12" account={teacherAccount} />)
  expect(await screen.findByText('Preview')).toBeTruthy()
  expect(screen.getAllByText('Alice Teacher').length).toBe(2)
  expect(screen.getByText('Maths A')).toBeTruthy()
  expect(screen.getByText('Maths')).toBeTruthy()
  expect(screen.getByText('2')).toBeTruthy()
  expect(screen.getAllByText('LKR 3,000.00').length).toBe(3)
  expect(screen.getAllByText('LKR 150.00').length).toBe(3)
  expect(screen.getAllByText('LKR 2,850.00').length).toBe(3)
  expect(screen.getByText('No finalized statements for this period yet.')).toBeTruthy()
  expect(fetch).toHaveBeenCalledWith(
    '/api/fees/teacher-summary/?month=12&year=2026',
    expect.objectContaining({ credentials: 'include' }),
  )
  expect(fetch).toHaveBeenCalledWith(
    '/api/statements/?month=12&year=2026',
    expect.objectContaining({ credentials: 'include' }),
  )
})

test('separates live preview from stored finalized statement totals and adjustment history', async () => {
  // Preview uses updated rate (10%), while finalized statement keeps stored 5% snapshot values.
  const livePreview = {
    ...samplePreview,
    commission_percentage: 10,
    totals: { total_collected: 4000, system_commission: 400, teacher_payout: 3600 },
    teachers: [{ ...samplePreview.teachers[0], total_collected: 4000, system_commission: 400, teacher_payout: 3600 }],
    classes: [{ ...samplePreview.classes[0], total_collected: 4000, system_commission: 400, teacher_payout: 3600 }],
  }
  vi.stubGlobal('fetch', mockGetRoutes({ preview: livePreview, statements: [sampleStatement] }))

  render(<TeacherSummary period="2026-12" account={teacherAccount} />)
  const previewSection = (await screen.findByRole('heading', { name: /Teacher payment summary/i })).closest('section')
  const finalizedSection = screen.getByRole('heading', { name: /Finalized statements/i }).closest('section')

  expect(within(previewSection).getByText('Preview')).toBeTruthy()
  expect(within(previewSection).getAllByText('LKR 4,000.00').length).toBe(3)
  expect(within(previewSection).getAllByText('LKR 3,600.00').length).toBe(3)

  expect(within(finalizedSection).getByText('Finalized')).toBeTruthy()
  expect(within(finalizedSection).getByText('5.00%')).toBeTruthy()
  expect(within(finalizedSection).getByText('#41')).toBeTruthy()
  expect(within(finalizedSection).getAllByText('LKR 3,000.00').length).toBe(2)
  expect(within(finalizedSection).getAllByText('LKR 2,850.00').length).toBe(2)
  expect(within(finalizedSection).getByText('LKR -50.00')).toBeTruthy()
  expect(within(finalizedSection).getByText('Correction of prior allocation')).toBeTruthy()
  expect(within(finalizedSection).getByText('demo-12-01')).toBeTruthy()
  // Teacher account cannot see admin-only finalize or adjustment controls.
  expect(screen.queryByRole('button', { name: 'Finalize' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Record adjustment' })).toBeNull()
})

test('admin finalization opens confirmation dialog and refreshes report and audit on success', async () => {
  let statementsData = []
  const onAuditChange = vi.fn()
  const fetch = vi.fn((url, options) => {
    if (url.startsWith('/api/fees/teacher-summary/')) return Promise.resolve(Response.json(samplePreview))
    if (url.startsWith('/api/statements/?')) return Promise.resolve(Response.json(statementsData))
    if (url === '/api/statements/finalize/' && options?.method === 'POST') {
      statementsData = [sampleStatement]
      return Promise.resolve(Response.json(sampleStatement, { status: 201 }))
    }
    return Promise.reject(new Error(`Unexpected URL: ${url}`))
  })
  vi.stubGlobal('fetch', fetch)

  const user = userEvent.setup()
  render(<TeacherSummary period="2026-12" account={adminAccount} onAuditChange={onAuditChange} />)

  const finalizeBtn = await screen.findByRole('button', { name: 'Finalize' })
  await user.click(finalizeBtn)
  const dialog = await screen.findByRole('dialog', { name: 'Finalize statement' })
  expect(dialog.textContent).toMatch(/Alice Teacher/i)
  expect(dialog.textContent).toMatch(/December 2026/i)
  expect(dialog.textContent).toMatch(/records the amount due/i)

  await user.click(within(dialog).getByRole('button', { name: 'Confirm finalization' }))
  expect(await screen.findByText(/Statement finalized for Alice Teacher/i)).toBeTruthy()
  await waitFor(() => expect(onAuditChange).toHaveBeenCalledTimes(1))
  expect(await screen.findByText('#41')).toBeTruthy()
})

test('reuses the same request_key when retrying a failed adjustment and does not refresh on failure', async () => {
  const onAuditChange = vi.fn()
  const sentKeys = []
  let previewCalls = 0
  let statementCalls = 0

  const fetch = vi.fn((url, options) => {
    if (url.startsWith('/api/fees/teacher-summary/')) {
      previewCalls += 1
      return Promise.resolve(Response.json(samplePreview))
    }
    if (url.startsWith('/api/statements/?')) {
      statementCalls += 1
      return Promise.resolve(Response.json([sampleStatement]))
    }
    if (url === '/api/statements/12/adjustments/' && options?.method === 'POST') {
      const body = JSON.parse(options.body)
      sentKeys.push(body.request_key)
      if (sentKeys.length === 1) {
        return Promise.resolve(Response.json({ detail: 'Temporary server error.' }, { status: 500 }))
      }
      return Promise.resolve(Response.json({ id: 7, statement: 12, ...body }, { status: 201 }))
    }
    return Promise.reject(new Error(`Unexpected URL: ${url}`))
  })
  vi.stubGlobal('fetch', fetch)

  const user = userEvent.setup()
  render(<TeacherSummary period="2026-12" account={adminAccount} onAuditChange={onAuditChange} />)

  await user.type(await screen.findByLabelText('Adjustment amount for statement 12'), '-25.00')
  await user.type(screen.getByLabelText('Adjustment reason for statement 12'), 'Late discount')
  await user.click(screen.getByRole('button', { name: 'Record adjustment' }))

  expect((await screen.findByRole('alert')).textContent).toMatch(/Temporary server error/i)
  expect(onAuditChange).not.toHaveBeenCalled()
  expect(previewCalls).toBe(1)
  expect(statementCalls).toBe(1)

  // Retry without modifying the draft — must reuse the exact same request_key.
  await user.click(screen.getByRole('button', { name: 'Record adjustment' }))
  expect(await screen.findByText('Adjustment recorded.')).toBeTruthy()
  expect(sentKeys).toHaveLength(2)
  expect(sentKeys[0]).toBeTruthy()
  expect(sentKeys[1]).toBe(sentKeys[0])
  await waitFor(() => expect(onAuditChange).toHaveBeenCalledTimes(1))
  expect(previewCalls).toBe(2)
  expect(statementCalls).toBe(2)
})

test('failed finalization does not refresh report or audit data', async () => {
  const onAuditChange = vi.fn()
  let previewCalls = 0
  const fetch = vi.fn((url, options) => {
    if (url.startsWith('/api/fees/teacher-summary/')) {
      previewCalls += 1
      return Promise.resolve(Response.json(samplePreview))
    }
    if (url.startsWith('/api/statements/?')) return Promise.resolve(Response.json([]))
    if (url === '/api/statements/finalize/' && options?.method === 'POST') {
      return Promise.resolve(Response.json({ detail: 'Finalization failed.' }, { status: 500 }))
    }
    return Promise.reject(new Error(`Unexpected URL: ${url}`))
  })
  vi.stubGlobal('fetch', fetch)

  const user = userEvent.setup()
  render(<TeacherSummary period="2026-12" account={adminAccount} onAuditChange={onAuditChange} />)

  await user.click(await screen.findByRole('button', { name: 'Finalize' }))
  await user.click(await screen.findByRole('button', { name: 'Confirm finalization' }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/Finalization failed/i)
  expect(onAuditChange).not.toHaveBeenCalled()
  expect(previewCalls).toBe(1)
})

test('reloads uncached preview data when the parent period prop changes', async () => {
  const janPreview = {
    ...samplePreview,
    month: 1,
    year: 2027,
    totals: { total_collected: 6000, system_commission: 300, teacher_payout: 5700 },
    teachers: [{ ...samplePreview.teachers[0], total_collected: 6000, system_commission: 300, teacher_payout: 5700 }],
    classes: [{ ...samplePreview.classes[0], total_collected: 6000, system_commission: 300, teacher_payout: 5700 }],
  }
  let previewCall = 0
  const fetch = vi.fn(url => {
    if (url.startsWith('/api/fees/teacher-summary/')) {
      previewCall += 1
      return Promise.resolve(Response.json(previewCall === 2 ? janPreview : samplePreview))
    }
    if (url.startsWith('/api/statements/')) return Promise.resolve(Response.json([]))
    return Promise.reject(new Error(`Unexpected URL: ${url}`))
  })
  vi.stubGlobal('fetch', fetch)

  const { rerender } = render(<TeacherSummary period="2026-12" />)
  expect(await screen.findAllByText('LKR 3,000.00')).toHaveLength(3)

  rerender(<TeacherSummary period="2027-01" />)
  expect(await screen.findAllByText('LKR 6,000.00')).toHaveLength(3)

  rerender(<TeacherSummary period="2026-12" />)
  await waitFor(() => expect(previewCall).toBe(3))
})

test('shows loading state before the preview resolves', async () => {
  let resolveRequest
  const fetch = vi.fn(url => {
    if (url.startsWith('/api/fees/teacher-summary/')) {
      return new Promise(resolve => { resolveRequest = resolve })
    }
    if (url.startsWith('/api/statements/')) return Promise.resolve(Response.json([]))
    return Promise.reject(new Error(`Unexpected URL: ${url}`))
  })
  vi.stubGlobal('fetch', fetch)

  render(<TeacherSummary period="2026-12" />)
  expect(screen.getByText('Loading payout preview…')).toBeTruthy()
  resolveRequest(Response.json(samplePreview))
  expect(await screen.findByText('Preview')).toBeTruthy()
})

test('renders zero totals and empty states when no records exist', async () => {
  vi.stubGlobal('fetch', mockGetRoutes({ preview: emptyPreview, statements: [] }))

  render(<TeacherSummary period="2026-01" />)
  expect(await screen.findByText('No payout preview records for this period.')).toBeTruthy()
  expect(screen.getByText('No classes found for this period.')).toBeTruthy()
  expect(screen.getByText('No finalized statements for this period yet.')).toBeTruthy()
  expect(screen.getAllByText('LKR 0.00')).toHaveLength(3)
})

test('handles HTTP 403 without exposing restricted report data', async () => {
  let periodCall = 0
  const fetch = vi.fn(url => {
    if (url === '/api/auth/me/') return Promise.resolve(Response.json(teacherAccount))
    if (url.startsWith('/api/fees/teacher-summary/')) {
      periodCall += 1
      if (periodCall === 1) return Promise.resolve(Response.json(samplePreview))
      return Promise.resolve(
        Response.json({ detail: 'You do not have permission to perform this action.' }, { status: 403 }),
      )
    }
    if (url.startsWith('/api/statements/')) return Promise.resolve(Response.json([]))
    return Promise.reject(new Error(`Unexpected URL: ${url}`))
  })
  vi.stubGlobal('fetch', fetch)

  const { rerender } = render(<TeacherSummary period="2026-12" />)
  expect(await screen.findByText('Maths A')).toBeTruthy()

  rerender(<TeacherSummary period="2027-01" />)
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toMatch(/do not have permission/i)
  expect(screen.queryByText('Maths A')).toBeNull()
  expect(screen.queryByText('Alice Teacher')).toBeNull()
  expect(screen.queryByText('LKR 3,000.00')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
})

test('renders error state with retry and recovers on non-403 failure', async () => {
  let previewCall = 0
  const fetch = vi.fn(url => {
    if (url.startsWith('/api/fees/teacher-summary/')) {
      previewCall += 1
      if (previewCall === 1) return Promise.resolve(Response.json({ detail: 'Server error.' }, { status: 500 }))
      return Promise.resolve(Response.json(samplePreview))
    }
    if (url.startsWith('/api/statements/')) return Promise.resolve(Response.json([]))
    return Promise.reject(new Error(`Unexpected URL: ${url}`))
  })
  vi.stubGlobal('fetch', fetch)

  const user = userEvent.setup()
  render(<TeacherSummary period="2026-12" />)
  expect(await screen.findByRole('alert')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('Maths A')).toBeTruthy()
})

test('hides December values immediately while January report is loading', async () => {
  let resolveJanuary
  const januaryPromise = new Promise(resolve => { resolveJanuary = resolve })
  const janPreview = {
    ...samplePreview,
    month: 1,
    year: 2027,
    totals: { total_collected: 6000, system_commission: 300, teacher_payout: 5700 },
    teachers: [{
      teacher_id: 9,
      teacher_name: 'Bob Teacher',
      total_collected: 6000,
      system_commission: 300,
      teacher_payout: 5700,
    }],
    classes: [{
      class_id: 8,
      class_name: 'Science B',
      subject: 'Science',
      teacher_id: 9,
      teacher_name: 'Bob Teacher',
      enrolled_students: 4,
      total_collected: 6000,
      system_commission: 300,
      teacher_payout: 5700,
    }],
  }

  let previewCall = 0
  const fetch = vi.fn(url => {
    if (url.startsWith('/api/fees/teacher-summary/')) {
      previewCall += 1
      return previewCall === 1 ? Promise.resolve(Response.json(samplePreview)) : januaryPromise
    }
    if (url.startsWith('/api/statements/')) return Promise.resolve(Response.json([]))
    return Promise.reject(new Error(`Unexpected URL: ${url}`))
  })
  vi.stubGlobal('fetch', fetch)

  const { rerender } = render(<TeacherSummary period="2026-12" />)
  expect(await screen.findByText('Maths A')).toBeTruthy()
  expect(screen.getAllByText('LKR 3,000.00')).toHaveLength(3)

  rerender(<TeacherSummary period="2027-01" />)
  expect(screen.getByText('Loading payout preview…')).toBeTruthy()
  expect(screen.queryByText('Maths A')).toBeNull()
  expect(screen.queryByText('Alice Teacher')).toBeNull()
  expect(screen.queryByText('LKR 3,000.00')).toBeNull()

  resolveJanuary(Response.json(janPreview))
  expect(await screen.findByText('Science B')).toBeTruthy()
  expect(screen.getAllByText('Bob Teacher')).toHaveLength(2)
  expect(screen.getAllByText('LKR 6,000.00')).toHaveLength(3)
})

const settingsFixture = {
  institute_name: 'APT Tuition',
  phone: '0112345678',
  address: 'Colombo',
  commission_percentage: '5.00',
  currency: 'LKR',
  updated_at: '2026-12-22T05:30:00Z',
}

test('settingsTimestamp formats UTC timestamps in Asia/Colombo and handles invalid values', () => {
  const formatted = settingsTimestamp('2026-12-22T05:30:00Z')
  expect(formatted).toMatch(/22 Dec 2026/)
  expect(formatted).toMatch(/11:00/)
  expect(settingsTimestamp('')).toBe('No update recorded')
  expect(settingsTimestamp(null)).toBe('No update recorded')
  expect(settingsTimestamp('not-a-date')).toBe('No update recorded')
})

test('Settings displays updated_at timestamp and open-vs-closed commission explanation', async () => {
  const fetch = vi.fn(url => {
    if (url === '/api/settings/') return Promise.resolve(Response.json(settingsFixture))
    if (url === '/api/audit/') return Promise.resolve(Response.json([]))
    return Promise.reject(new Error(`Unexpected URL: ${url}`))
  })
  vi.stubGlobal('fetch', fetch)

  render(<Settings account={adminAccount} />)
  expect(await screen.findByText(/apply only to open\/live payout previews/i)).toBeTruthy()
  expect(screen.getByText(/do not change already finalized\/closed statements/i)).toBeTruthy()
  const timeEl = screen.getByText(/11:00/)
  expect(timeEl.tagName).toBe('TIME')
  expect(timeEl.getAttribute('datetime')).toBe('2026-12-22T05:30:00Z')
})

test('successful settings save refreshes AuditHistory while failed save does not', async () => {
  let auditCalls = 0
  let saveCalls = 0
  const fetch = vi.fn((url, options) => {
    if (url === '/api/settings/' && (!options?.method || options.method === 'GET')) {
      return Promise.resolve(Response.json(settingsFixture))
    }
    if (url === '/api/settings/' && options?.method === 'PUT') {
      saveCalls += 1
      if (saveCalls === 1) {
        return Promise.resolve(Response.json({ detail: 'Save failed.' }, { status: 500 }))
      }
      return Promise.resolve(Response.json({
        ...settingsFixture,
        commission_percentage: '10.00',
        updated_at: '2026-12-22T06:00:00Z',
      }))
    }
    if (url === '/api/audit/') {
      auditCalls += 1
      return Promise.resolve(Response.json([]))
    }
    return Promise.reject(new Error(`Unexpected URL: ${url}`))
  })
  vi.stubGlobal('fetch', fetch)

  const user = userEvent.setup()
  render(<Settings account={adminAccount} />)
  expect(await screen.findByText(/11:00/)).toBeTruthy()
  await waitFor(() => expect(auditCalls).toBe(1))

  const rateInput = screen.getByLabelText('Default commission (%)')
  await user.clear(rateInput)
  await user.type(rateInput, '10.00')
  await user.click(screen.getByRole('button', { name: 'Save settings' }))
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save settings' }))

  expect((await screen.findAllByText(/Save failed/i)).length).toBeGreaterThan(0)
  expect(auditCalls).toBe(1)

  await user.click(screen.getByRole('button', { name: 'Save settings' }))
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save settings' }))

  expect((await screen.findAllByText('Settings saved successfully.')).length).toBeGreaterThan(0)
  expect(await screen.findByText(/11:30/)).toBeTruthy()
  await waitFor(() => expect(auditCalls).toBe(2))
})

test('credential update clears form fields and notifies parent with updated username', async () => {
  const onAccountChange = vi.fn()
  const fetch = vi.fn((url, options) => {
    if (url === '/api/settings/') return Promise.resolve(Response.json(settingsFixture))
    if (url === '/api/audit/') return Promise.resolve(Response.json([]))
    if (url === '/api/auth/change-credentials/' && options?.method === 'POST') {
      return Promise.resolve(Response.json({ detail: 'Admin credentials updated.', username: 'new_admin' }))
    }
    return Promise.reject(new Error(`Unexpected URL: ${url}`))
  })
  vi.stubGlobal('fetch', fetch)

  const user = userEvent.setup()
  render(<Settings account={adminAccount} onAccountChange={onAccountChange} />)
  const currentUser = await screen.findByLabelText('Current username')
  const currentPass = screen.getByLabelText('Current password')
  const newUser = screen.getByLabelText('New username')
  const newPass = screen.getByLabelText('New password')
  const confirmPass = screen.getByLabelText('Confirm new password')

  await user.type(currentUser, 'admin')
  await user.type(currentPass, 'OldPassword123!')
  await user.type(newUser, 'new_admin')
  await user.type(newPass, 'NewPassword456!')
  await user.type(confirmPass, 'NewPassword456!')
  await user.click(screen.getByRole('button', { name: 'Update credentials' }))
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Update credentials' }))

  expect(await screen.findByText('Admin credentials updated.')).toBeTruthy()
  expect(onAccountChange).toHaveBeenCalledWith('new_admin')
  expect(currentUser.value).toBe('')
  expect(currentPass.value).toBe('')
  expect(newUser.value).toBe('')
  expect(newPass.value).toBe('')
  expect(confirmPass.value).toBe('')
})

test('export and SQLite backup errors display safely', async () => {
  const backupMessage = 'Database backup download is available only when using a file-based SQLite database.'
  const fetch = vi.fn(url => {
    if (url === '/api/settings/') return Promise.resolve(Response.json(settingsFixture))
    if (url === '/api/audit/') return Promise.resolve(Response.json([]))
    if (url === '/api/settings/export/?type=fees') {
      return Promise.resolve(Response.json({ type: 'Choose students, classes, or fees.' }, { status: 400 }))
    }
    if (url === '/api/settings/backup/') {
      return Promise.resolve(Response.json({ detail: backupMessage }, { status: 400 }))
    }
    return Promise.reject(new Error(`Unexpected URL: ${url}`))
  })
  vi.stubGlobal('fetch', fetch)

  const user = userEvent.setup()
  render(<Settings account={adminAccount} />)
  await user.click(await screen.findByRole('button', { name: 'Export fee records' }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/Choose students, classes, or fees/i)

  await user.click(screen.getByRole('button', { name: 'Download database backup' }))
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Download backup' }))
  expect((await screen.findByRole('alert')).textContent).toBe(backupMessage)
})
