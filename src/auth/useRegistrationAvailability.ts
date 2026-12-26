import { useEffect, useState } from 'react'
import { isMock } from '../api'
import { getRegistrationAvailability } from './registration-api'

type Availability = 'loading' | 'enabled' | 'disabled'

/** Fail closed: registration is optional and a missing endpoint must not block sign-in. */
export function useRegistrationAvailability() {
  const [availability, setAvailability] = useState<Availability>(isMock ? 'disabled' : 'loading')
  useEffect(() => {
    if (isMock) return
    const controller = new AbortController()
    void getRegistrationAvailability(controller.signal).then(result => {
      if (!controller.signal.aborted) setAvailability(result.enabled ? 'enabled' : 'disabled')
    }).catch(() => {
      if (!controller.signal.aborted) setAvailability('disabled')
    })
    return () => controller.abort()
  }, [])
  return availability
}
