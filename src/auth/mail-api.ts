import { api, boolean, record } from '../api'

/** Availability probes are public and optional. A legacy/proxy 401 must
 * never invalidate the shared auth session or abort a concurrent sign-in. */
export async function readPublicMailFlag(path: string, signal: AbortSignal): Promise<boolean> {
  const response = await fetch(api.url('auth', path), {
    credentials: 'same-origin', cache: 'no-store', redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
  })
  if (response.status !== 200) return false
  return boolean(record(await response.json()).enabled)
}

export function getPasswordResetAvailability(signal: AbortSignal) {
  return readPublicMailFlag('/auth/password-reset', signal)
}

function submitMail(path: string, payload: { email: string } | { token: string; new_password?: string }, signal: AbortSignal) {
  return api.requestNoContent('auth', path, {
    ...api.json(payload), signal, cache: 'no-store', redirect: 'error',
  })
}

export const resendVerification = (email: string, signal: AbortSignal) =>
  submitMail('/auth/email-verification/resend', { email }, signal)

export const confirmVerification = (token: string, signal: AbortSignal) =>
  submitMail('/auth/email-verification/confirm', { token }, signal)

export const requestPasswordReset = (email: string, signal: AbortSignal) =>
  submitMail('/auth/password-reset/request', { email }, signal)

export const confirmPasswordReset = (token: string, password: string, signal: AbortSignal) =>
  submitMail('/auth/password-reset/confirm', { token, new_password: password }, signal)
