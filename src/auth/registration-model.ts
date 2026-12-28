import { ApiError } from '../api'
import { isValidEmail, passwordValidation, retryAfterSeconds } from './mail-model'
import type { RegistrationRequest } from '../contracts/http'

export type RegistrationFields = RegistrationRequest & { confirmPassword: string }
export type RegistrationField = keyof RegistrationFields
export type RegistrationErrors = Partial<Record<RegistrationField, string>>

export function validateRegistration(fields: RegistrationFields) {
  const payload: RegistrationRequest = {
    email: fields.email.trim().toLowerCase(),
    username: fields.username.trim().toLowerCase(),
    password: fields.password,
  }
  const errors: RegistrationErrors = {}
  if (!isValidEmail(payload.email)) errors.email = 'Enter a valid email address.'
  if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(payload.username)) {
    errors.username = 'Use 3–32 characters: letters, numbers, dots, hyphens or underscores; start with a letter or number.'
  }
  const invalidPassword = passwordValidation(payload.password)
  if (invalidPassword) errors.password = invalidPassword
  if (!fields.confirmPassword || fields.confirmPassword !== payload.password) errors.confirmPassword = 'Passwords do not match.'
  return { payload, errors }
}

export function registrationFailure(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 400) return 'Check the information you entered and try again.'
    if (error.status === 409) return 'Account creation is unavailable. Change your email or username, or sign in if you already have an account.'
    if (error.status === 429) {
      const seconds = retryAfterSeconds(error.retryAfter)
      return seconds === null ? 'Too many registration attempts. Please try again later.'
        : `Too many registration attempts. Please try again in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`
    }
    if (error.status === 403) return 'Registration is not available from this address. Open the official application and try again.'
    if (error.status === 404) return 'Registration is currently unavailable. You can still sign in.'
  }
  return 'Could not create an account. If an account was already created, try signing in before submitting again.'
}
