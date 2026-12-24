import { useCallback, useEffect, useRef, useState } from 'react'
import { subscribeToCacheUpdates } from '../api'

export function useLoad(loader, deps = []) {
  const [data, setData] = useState(() => loader.getCachedData?.() ?? null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(() => loader.getCachedData?.() == null)
  const latest = useRef(0)

  const run = useCallback(async () => {
    const current = ++latest.current
    setBusy(loader.getCachedData?.() == null)
    setError('')
    try {
      const result = await loader()
      if (latest.current === current) setData(result)
    } catch (loadError) {
      if (latest.current === current) setError(loadError.message)
    } finally {
      if (latest.current === current) setBusy(false)
    }
  }, [loader, ...deps])

  useEffect(() => {
    const cacheKey = loader.cacheKey?.()
    const cacheMap = loader.cacheMap
    if (!cacheKey && !cacheMap) return undefined
    return subscribeToCacheUpdates((key, freshData) => {
      if (cacheMap?.[key]) setData(current => ({ ...(current || {}), [cacheMap[key]]: freshData }))
      else if (key === cacheKey) setData(freshData)
    })
  }, [loader])

  useEffect(() => {
    setData(loader.getCachedData?.() ?? null)
    run()
    return () => { latest.current += 1 }
  }, [run])
  return { data, error, busy, run }
}
