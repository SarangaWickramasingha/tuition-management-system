export function can(account, key) {
  return Array.isArray(account?.permissions) && account.permissions.includes(key)
}

export function allowedPath(account, path) {
  const office = can(account, 'office')
  const linked = Number.isInteger(account?.teacher_id) && account.teacher_id > 0
  if (path === '/settings') return can(account, 'settings')
  if (path === '/classes') return can(account, 'classes.read') && (office || linked)
  if (path === '/fees') return office || (linked && can(account, 'reports.own'))
  return office && ['/', '/teachers', '/students'].includes(path)
}
