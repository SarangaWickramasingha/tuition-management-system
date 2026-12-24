const CACHE_STALE_MS = 10_000
const CACHE_MAX_AGE_MS = 5 * 60_000
const responseCache = new Map()
const pendingRequests = new Map()

function cacheKeyFor(path) {
  const query = path.indexOf('?')
  if (query < 0) return path
  const params = new URLSearchParams(path.slice(query + 1))
  params.sort()
  return path.slice(0, query) + (params.size ? '?' + params : '')
}

// The client supplies the transport, so the cache never imports the client.
export function cachedGet(path, fetcher) {
  const key = cacheKeyFor(path)
  const cached = responseCache.get(key)
  const age = cached ? Date.now() - cached.savedAt : Infinity
  if (age > CACHE_MAX_AGE_MS) return refreshGet(path, key, fetcher)
  if (age > CACHE_STALE_MS) refreshGet(path, key, fetcher).catch(() => {})
  return cached.data
}

function refreshGet(path, key, fetcher) {
  if (pendingRequests.has(key)) return pendingRequests.get(key)
  const pending = fetcher(path).then(data => {
    // Invalidation detaches the old request without affecting unrelated keys.
    if (pendingRequests.get(key) === pending) {
      responseCache.set(key, { data, savedAt: Date.now() })
      if (typeof window !== 'undefined') {
        // Subscribers such as usePagedList match the original request URL.
        window.dispatchEvent(new CustomEvent('api-cache-update', { detail: { key: path, data } }))
      }
    }
    return data
  }).finally(() => {
    if (pendingRequests.get(key) === pending) pendingRequests.delete(key)
  })
  pendingRequests.set(key, pending)
  return pending
}

export function invalidateAfterMutation(path) {
  const resource = path.split('?')[0].match(/^\/(teachers|classes|students|fees|settings)(?:\/|$)/)?.[1]
  if (!resource) {
    clearResponseCache()
    return
  }
  const affected = {
    teachers: ['teachers', 'classes', 'students', 'fees'],
    classes: ['classes', 'students', 'fees'],
    students: ['students', 'classes', 'fees'],
    fees: ['fees', 'students'],
    settings: ['settings', 'fees'],
  }[resource]
  affected.push('dashboard', 'reports', 'statements', 'audit')
  for (const cache of [responseCache, pendingRequests]) {
    for (const key of cache.keys()) {
      if (affected.includes(key.split(/[/?]/)[1])) cache.delete(key)
    }
  }
}

export function clearResponseCache() {
  responseCache.clear()
  pendingRequests.clear()
}

export function peek(path) {
  const cached = responseCache.get(cacheKeyFor(path))
  return cached && Date.now() - cached.savedAt <= CACHE_MAX_AGE_MS ? cached.data : null
}

export function subscribeToCacheUpdates(listener) {
  if (typeof window === 'undefined') return () => {}
  const handler = event => listener(event.detail.key, event.detail.data)
  window.addEventListener('api-cache-update', handler)
  return () => window.removeEventListener('api-cache-update', handler)
}
