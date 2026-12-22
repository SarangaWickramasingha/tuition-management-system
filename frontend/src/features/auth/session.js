export function can(account, key) {
  return Array.isArray(account?.permissions) && account.permissions.includes(key)
}
