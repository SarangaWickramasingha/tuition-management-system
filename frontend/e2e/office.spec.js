import { randomBytes } from 'node:crypto'
import { expect, test } from '@playwright/test'

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const select = (scope, name) => scope.getByRole('combobox', { name, exact: true })

async function saveRecord(page, resource) {
  await button(page, 'Continue').click()
  const response = page.waitForResponse(r =>
    r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/' + resource + '/')
  await button(page, 'Confirm and save').click()
  const saved = await response
  expect(saved.status()).toBe(201)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  return (await saved.json()).id
}

async function enrollStudent(page, label) {
  const id = randomBytes(4).toString('hex')
  const teacher = 'Maya ' + label
  const course = 'Algebra ' + label
  const student = 'Isha ' + label
  const dialog = page.getByRole('dialog')

  await page.goto('/teachers')
  await button(page, 'Add teacher').click()
  await dialog.getByLabel('Teacher name').fill(teacher)
  await dialog.getByLabel('Subject').fill('Mathematics')
  await dialog.getByLabel('Email').fill(id + '@example.com')
  await dialog.getByLabel('Phone').fill('0770000001')
  const teacherId = await saveRecord(page, 'teachers')

  await page.goto('/classes')
  await button(page, 'Add class').click()
  await dialog.getByLabel('Class name').fill(course)
  await select(dialog, 'Grade').selectOption({ label: 'Grade 10' })
  await select(dialog, 'Teacher').selectOption(String(teacherId))
  await select(dialog, 'Day').selectOption({ label: 'Wednesday' })
  await dialog.getByLabel('Start time').fill('15:00')
  await dialog.getByLabel('End time').fill('16:30')
  await dialog.getByLabel('Monthly fee (LKR)').fill('3000')
  const classId = await saveRecord(page, 'classes')

  await page.goto('/students')
  await button(page, 'Register student').click()
  await dialog.getByLabel('Student ID').fill('ST' + id)
  await dialog.getByLabel('Full name').fill(student)
  await select(dialog, 'Grade').selectOption({ label: 'Grade 10' })
  await dialog.getByLabel('Guardian phone').fill('0770000002')
  await dialog.getByRole('checkbox', { name: new RegExp(course) }).check()
  const studentId = await saveRecord(page, 'students')
  return { classId, studentId, student }
}

async function createAndSettle(page, { classId, studentId, student }) {
  await page.goto('/fees?status=Unpaid')
  const dialog = page.getByRole('dialog')
  await select(page, 'Class').selectOption(String(classId))
  await button(page, 'Add fee record').click()
  await select(dialog, 'Student').selectOption(String(studentId))
  await expect(select(dialog, 'Enrolled class')).toHaveValue(String(classId))
  await expect(dialog.getByLabel('Amount (LKR)')).toHaveValue(/^3000(\.00)?$/)
  await button(dialog, 'Create record').click()

  const mark = button(page, 'Mark paid')
  await expect(mark).toHaveCount(1)
  await mark.click()
  await expect(dialog).toContainText(student)
  const date = dialog.getByLabel('Payment date')
  const paidOn = (await date.inputValue()).slice(0, 8) + '01'
  await date.fill(paidOn)

  // Fail only the first confirmation. The second submission must reach Django.
  await page.route(/\/api\/fees\/\d+\/$/, route => route.fulfill({
    status: 400, json: { detail: 'Please retry the payment' },
  }), { times: 1 })
  await button(dialog, 'Confirm payment').click()
  await expect(dialog.getByRole('alert')).toHaveText('Please retry the payment')
  await expect(date).toHaveValue(paidOn)
  await button(dialog, 'Confirm payment').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText(/No fees match these filters/)).toBeVisible()
  await expect(mark).toHaveCount(0)
  await expect(select(page, 'Status')).toBeFocused()

  await select(page, 'Status').selectOption('Paid')
  await button(page, 'View record').click()
  await expect(dialog).toContainText(student)
  await expect(dialog).toContainText('3,000.00')
  await expect(dialog).toContainText(paidOn)
  await page.keyboard.press('Escape')
}

for (const [label, width] of [['Desktop', 1440], ['Mobile', 375]]) {
  test('office enrollment and payment at ' + width + 'px', async ({ page, baseURL }) => {
    test.setTimeout(90000)
    expect(baseURL, 'Use the isolated Playwright servers').toBe('http://127.0.0.1:5174')
    await page.setViewportSize({ width, height: 860 })
    await page.goto('/')
    await page.getByLabel('Username').fill('office')
    await page.getByLabel('Password').fill(process.env.E2E_OFFICE_PASSWORD)
    await button(page, 'Sign in').click()
    await expect(page.getByRole('heading', { name: 'Office overview' })).toBeVisible()
    const before = await (await page.request.get('/api/dashboard/')).json()
    const enrollment = await enrollStudent(page, label)
    await createAndSettle(page, enrollment)
    await page.goto('/')
    const count = before.paid_fees_count + 1
    await expect(page.getByText(count + ' of ' + (before.total_fees_count + 1) + ' recorded fees paid')).toBeVisible()
    const summary = await page.request.get('/api/fees/teacher-summary/?year=2026&month=12')
    expect(summary.status()).toBe(403)
  })
}
