import { useEffect, useState } from 'react'
import { isMock } from '../api'
import { getPasswordResetAvailability } from './mail-api'

export function usePasswordResetAvailability() {
  const [availability, setAvailability] = useState<'loading' | 'enabled' | 'disabled'>(isMock ? 'disabled' : 'loading')
  useEffect(() => {
    if (isMock) return
    const controller = new AbortController()
    void getPasswordResetAvailability(controller.signal).then(enabled => {
      if (!controller.signal.aborted) setAvailability(enabled ? 'enabled' : 'disabled')
    }).catch(() => {
      if (!controller.signal.aborted) setAvailability('disabled')
    })
    return () => controller.abort()
  }, [])
  return availability
}
