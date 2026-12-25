import { useCallback, useEffect, useRef, useState } from 'react'
import { subscribeToCacheUpdates } from '../api/cache.js'
import { freshGet, request } from '../api/client.js'

export function normalizePageData(payload) {
  if (Array.isArray(payload)) {
    return { count: payload.length, results: payload, next: null, previous: null }
  }
  return payload
}

export function buildFilterKey(params = {}) {
  const entries = Object.entries(params || {})
    .map(([key, value]) => [key, typeof value === 'string' ? value.trim() : value])
    .filter(([, value]) => value !== undefined && value !== null && value !== '' && value !== 'All')
    .sort(([a], [b]) => a.localeCompare(b))
  const search = new URLSearchParams()
  entries.forEach(([key, value]) => search.set(key, String(value)))
  return search.toString()
}

export function buildPagedUrl(path, filterKey, page, pageSize) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  const search = new URLSearchParams(filterKey)
  search.set('page', String(page))
  search.set('page_size', String(pageSize))
  return `${normalizedPath}?${search.toString()}`
}

// Call in usePagedList. Pass the stable state setter.
export function useLatestPage(url, revision, setState, options = {}) {
  const prevUrlRef = useRef('')
  const onExhaustedRef = useRef(options.onExhaustedPage)
  onExhaustedRef.current = options.onExhaustedPage

  useEffect(() => {
    let active = true
    const sameUrl = prevUrlRef.current === url
    const useFresh = Boolean(options.forceFresh || (sameUrl && revision > 0))
    prevUrlRef.current = url

    setState(current => (sameUrl
      ? { ...current, busy: true, error: null }
      : { data: null, busy: true, error: null }))

    const unsubscribe = subscribeToCacheUpdates((key, updated) => {
      if (active && key === url) {
        setState({ data: normalizePageData(updated), busy: false, error: null })
      }
    })

    const fetcher = useFresh ? freshGet : request
    fetcher(url).then(
      data => {
        if (active) setState({ data: normalizePageData(data), busy: false, error: null })
      },
      error => {
        if (!active) return
        if (error?.status === 404 && onExhaustedRef.current?.()) return
        setState({ data: null, busy: false, error })
      },
    )

    return () => {
      active = false
      unsubscribe()
    }
  }, [url, revision, setState, options.forceFresh])
}

export function usePagedList(path, params = {}, pageSize = 20) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  const filterKey = buildFilterKey(params)
  const scopeKey = `${normalizedPath}|${pageSize}|${filterKey}`

  const [pageState, setPageState] = useState({ scopeKey, value: 1 })
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState({ data: null, busy: true, error: null })

  const page = pageState.scopeKey === scopeKey ? pageState.value : 1
  const setPage = useCallback(next => {
    setPageState(current => {
      const base = current.scopeKey === scopeKey ? current.value : 1
      const resolved = typeof next === 'function' ? next(base) : next
      return { scopeKey, value: Math.max(1, Number(resolved) || 1) }
    })
  }, [scopeKey])

  const reload = useCallback(() => {
    setRevision(current => current + 1)
  }, [])

  const url = buildPagedUrl(normalizedPath, filterKey, page, pageSize)

  useLatestPage(url, revision, setState, {
    onExhaustedPage: () => {
      if (page > 1) {
        setPage(page - 1)
        return true
      }
      return false
    },
  })

  return {
    data: state.data,
    busy: state.busy,
    error: state.error,
    page,
    setPage,
    reload,
  }
}
