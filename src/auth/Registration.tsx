import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { ApiError } from '../api'
import { mailPauseSeconds, retryAfterSeconds } from './mail-model'
import { useCooldown } from './useCooldown'
import { Feedback, LabelledInput } from '../shared/ui'
import { AuthLayout } from './AuthLayout'
import { PasswordField } from './PasswordField'
import { registerAccount } from './registration-api'
import { registrationFailure, validateRegistration, type RegistrationErrors, type RegistrationField } from './registration-model'

export function Registration({ signIn, onSuccess }: { signIn: ReactNode; onSuccess: (email: string) => void }) {
  const [errors, setErrors] = useState<RegistrationErrors>({})
  const [failure, setFailure] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const { remaining, start } = useCooldown()
  const request = useRef<AbortController | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
    return () => request.current?.abort()
  }, [])

  function clearField(field: RegistrationField) {
    setErrors(previous => ({ ...previous, [field]: undefined }))
  }

  function field(field: RegistrationField) {
    return {
      id: `register-${field}`,
      name: field,
      'aria-invalid': Boolean(errors[field]),
      'aria-describedby': errors[field] ? `register-${field}-error` : undefined,
      onChange: () => clearField(field),
      disabled: submitting,
      required: true,
    }
  }

  function fieldError(field: RegistrationField) {
    return errors[field] && <Feedback id={`register-${field}-error`} className="error" kind="alert">{errors[field]}</Feedback>
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (request.current || remaining > 0) return
    const form = event.currentTarget
    const data = new FormData(form)
    const { payload, errors: nextErrors } = validateRegistration({
      email: String(data.get('email') ?? ''), username: String(data.get('username') ?? ''),
      password: String(data.get('password') ?? ''), confirmPassword: String(data.get('confirmPassword') ?? ''),
    })
    setErrors(nextErrors)
    setFailure(null)
    const first = Object.keys(nextErrors)[0]
    if (first) {
      const invalid = form.elements.namedItem(first)
      if (invalid instanceof HTMLElement) invalid.focus()
      return
    }
    const controller = new AbortController()
    request.current = controller
    setSubmitting(true)
    try {
      await registerAccount(payload, controller.signal)
      if (!controller.signal.aborted) {
        form.reset()
        onSuccess(payload.email)
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setFailure(registrationFailure(error))
        if (error instanceof ApiError && error.status === 429) start(retryAfterSeconds(error.retryAfter) ?? mailPauseSeconds)
      }
    } finally {
      request.current = null
      if (!controller.signal.aborted) setSubmitting(false)
    }
  }

  return <AuthLayout>
    <form className="login-form" onSubmit={submit} noValidate aria-busy={submitting}>
      <h1 ref={heading} tabIndex={-1}>Create your account</h1>
      <LabelledInput label="Username" {...field('username')} autoComplete="username" placeholder="Your username" />
      {fieldError('username')}
      <LabelledInput label="Email" {...field('email')} type="email" autoComplete="email" placeholder="you@example.com" />
      {fieldError('email')}
      <PasswordField label="Password" {...field('password')} autoComplete="new-password" maxLength={1024} placeholder="At least 15 characters" />
      {fieldError('password')}
      <p className="muted auth-field-hint">Use at least 15 characters.</p>
      <PasswordField label="Confirm password" {...field('confirmPassword')} autoComplete="new-password" maxLength={1024} placeholder="Re-enter your password" />
      {fieldError('confirmPassword')}
      {failure && <Feedback className="error" kind="alert">{failure}</Feedback>}
      <button className="primary" type="submit" disabled={submitting || remaining > 0}>{submitting ? 'Creating account…' : remaining > 0 ? `Try again in ${remaining}s` : 'Create account'}</button>
      <div className="auth-account-prompt"><span>Already have an account?</span>{signIn}</div>
    </form>
  </AuthLayout>
}
