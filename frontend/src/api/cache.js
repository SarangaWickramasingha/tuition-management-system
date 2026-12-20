const CACHE_STALE_MS = 10_000
const CACHE_MAX_AGE_MS = 5 * 60_000
const responseCache = new Map()
const pendingRequests = new Map()
let cacheGeneration = 0

// The client supplies the transport, so the cache never imports the client.
export function cachedGet(path, fetcher) {
  const cached = responseCache.get(path)
  const age = cached ? Date.now() - cached.savedAt : Infinity
  if (age > CACHE_MAX_AGE_MS) return refreshGet(path, fetcher)
  if (age > CACHE_STALE_MS) refreshGet(path, fetcher).catch(() => {})
  return cached.data
}

function refreshGet(path, fetcher) {
  if (pendingRequests.has(path)) return pendingRequests.get(path)
  const generation = cacheGeneration
  const pending = fetcher(path).then(data => {
    if (generation === cacheGeneration) {
      responseCache.set(path, { data, savedAt: Date.now() })
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('api-cache-update', { detail: { key: path, data } }))
      }
    }
    return data
  }).finally(() => {
    if (pendingRequests.get(path) === pending) pendingRequests.delete(path)
  })
  pendingRequests.set(path, pending)
  return pending
}

export function invalidateAfterMutation(path) {
  const resource = path.split('?')[0].match(/^\/(teachers|classes|students|fees|settings)(?:\/|$)/)?.[1]
  if (!resource) {
    clearResponseCache()
    return
  }
  const affected = {
    teachers: ['/teachers/', '/classes/', '/dashboard/', '/fees/'],
    classes: ['/classes/', '/students/', '/dashboard/', '/fees/'],
    students: ['/students/', '/dashboard/', '/fees/'],
    fees: ['/fees/', '/dashboard/'],
    settings: ['/settings/', '/fees/teacher-summary/'],
  }[resource]
  cacheGeneration += 1
  for (const key of responseCache.keys()) if (affected.some(prefix => key.startsWith(prefix))) responseCache.delete(key)
  for (const key of pendingRequests.keys()) if (affected.some(prefix => key.startsWith(prefix))) pendingRequests.delete(key)
}

export function clearResponseCache() {
  cacheGeneration += 1
  responseCache.clear()
  pendingRequests.clear()
}

export function peek(path) {
  const cached = responseCache.get(path)
  return cached && Date.now() - cached.savedAt <= CACHE_MAX_AGE_MS ? cached.data : null
}

export function subscribeToCacheUpdates(listener) {
  if (typeof window === 'undefined') return () => {}
  const handler = event => listener(event.detail.key, event.detail.data)
  window.addEventListener('api-cache-update', handler)
  return () => window.removeEventListener('api-cache-update', handler)
}
