import { useCallback, useEffect, useState } from 'react'
import { subscribeToCacheUpdates } from '../api'

export function useLoad(loader, deps = []) {
  const [data, setData] = useState(() => loader.getCachedData?.() ?? null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(() => loader.getCachedData?.() == null)

  const run = useCallback(async () => {
    if (loader.getCachedData?.() == null) setBusy(true)
    setError('')
    try {
      setData(await loader())
    } catch (loadError) {
      setError(loadError.message)
    } finally {
      setBusy(false)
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

  useEffect(() => { run() }, [run])
  return { data, error, busy, run }
}
