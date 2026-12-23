import { freshGet, request } from '../../api/client.js'

export function createCharge(student, course, period, amount) {
  const [year, month] = period.split('-').map(Number)
  const body = {
    student: Number(student.id),
    tuition_class: Number(course.id),
    year,
    month,
    amount,
    status: 'Unpaid',
  }
  return request('/fees/', { method: 'POST', body: JSON.stringify(body) })
}

export function getFee(id) {
  return freshGet(`/fees/${Number(id)}/`)
}

export async function confirmFee(id, date) {
  try {
    const row = await request(`/fees/${Number(id)}/`, {
      method: 'PATCH', body: JSON.stringify({ status: 'Paid', paid_date: date }),
    })
    return { row, conflict: false }
  } catch (error) {
    if (error.status === 409 && error.payload?.current)
      return { row: error.payload.current, conflict: true }
    throw error
  }
}
