import { useEffect, useState } from 'react'

const PHONE_MEDIA_QUERY = '(max-width: 767px)'

export function useIsPhone() {
  const [isPhone, setIsPhone] = useState(() => (
    typeof window !== 'undefined' && window.matchMedia?.(PHONE_MEDIA_QUERY).matches === true
  ))

  useEffect(() => {
    const media = window.matchMedia?.(PHONE_MEDIA_QUERY)
    if (!media) return undefined
    const update = event => setIsPhone(event.matches)
    setIsPhone(media.matches)
    media.addEventListener?.('change', update)
    return () => media.removeEventListener?.('change', update)
  }, [])

  return isPhone
}
