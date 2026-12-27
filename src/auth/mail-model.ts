import { ApiError } from '../api'

import { mailPauseSeconds, retryAfterSeconds } from './mail-validation'
export { isValidEmail, mailPauseSeconds, passwordValidation, retryAfterSeconds } from './mail-validation'

type MailError = { kind: 'invalid-link' | 'invalid-input' | 'forbidden' | 'unavailable'; message: string }
  | { kind: 'rate-limited'; message: string; seconds: number }

export function describeMailFailure(error: unknown, action: 'request' | 'verify' | 'reset'): MailError {
  if (error instanceof ApiError) {
    if (error.status === 410 && action !== 'request') {
      return { kind: 'invalid-link', message: 'This link is no longer valid. Request a new link or try signing in.' }
    }
    if (error.status === 400) {
      return action === 'verify'
        ? { kind: 'invalid-link', message: 'This confirmation link is invalid. Request a new link.' }
        : { kind: 'invalid-input', message: action === 'reset' ? 'Check your password and try again.' : 'Enter a valid email address.' }
    }
    if (error.status === 403 && error.code === 'ORIGIN_FORBIDDEN') {
      return { kind: 'forbidden', message: 'Open the official application and try again.' }
    }
    if (error.status === 429) {
      return { kind: 'rate-limited', message: 'Too many attempts. Please wait before trying again.', seconds: retryAfterSeconds(error.retryAfter) ?? mailPauseSeconds }
    }
  }
  return { kind: 'unavailable', message: action === 'request' ? 'The service is temporarily unavailable. Try again later.'
    : action === 'reset' ? 'Could not confirm the password change. Try signing in with your new password before retrying.'
      : 'Could not confirm your email. Try signing in first, or retry manually.' }
}
