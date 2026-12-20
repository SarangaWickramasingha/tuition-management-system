export const monthNames = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

const amounts = new Intl.NumberFormat('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const amountLabel = value => amounts.format(Number(value || 0))
export const money = value => `LKR ${amountLabel(value)}`
export const billing = fee => `${monthNames[(fee.month || 1) - 1]?.slice(0, 3)} ${fee.year}`
export const dueDate = fee => `${fee.year}-${String(fee.month).padStart(2, '0')}-01`

export function localDate() {
  const now = new Date()
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')
}
