import { api, boolean, record } from '../api'
import type { RegistrationAvailability, RegistrationRequest } from '../contracts/http'

export function getRegistrationAvailability(signal: AbortSignal) {
  return api.request('auth', '/auth/registration', (value): RegistrationAvailability => ({
    enabled: boolean(record(value).enabled),
  }), { signal })
}

export function registerAccount(payload: RegistrationRequest, signal: AbortSignal) {
  return api.request('auth', '/auth/register', value => {
    if (value !== undefined) throw new Error('Expected an empty registration response')
    return null
  }, { ...api.json(payload), signal })
}
