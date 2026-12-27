import { api } from '../api'
import { readPublicMailFlag } from './mail-api'
import type { RegistrationAvailability, RegistrationRequest } from '../contracts/http'

export async function getRegistrationAvailability(signal: AbortSignal): Promise<RegistrationAvailability> {
  return { enabled: await readPublicMailFlag('/auth/registration', signal) }
}

export function registerAccount(payload: RegistrationRequest, signal: AbortSignal) {
  return api.requestNoContent('auth', '/auth/register', { ...api.json(payload), signal })
}
