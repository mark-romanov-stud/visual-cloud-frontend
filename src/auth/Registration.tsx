import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { ApiError, isLocalMock } from '../api'
import { mailPauseSeconds, retryAfterSeconds } from './mail-model'
import { useCooldown } from './useCooldown'
import { Feedback, LabelledInput, PendingIndicator } from '../shared/ui'
import { AuthDemoNotice, AuthLayout } from './AuthLayout'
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
      'aria-describedby': errors[field] ? `register-${field}-error` : field === 'password' ? 'register-password-hint' : undefined,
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

  function fillDemo(form: HTMLFormElement | null) {
    if (!isLocalMock || !form) return
    const username = 'sample_' + crypto.randomUUID().slice(0, 8)
    const password = 'Local-sample-' + crypto.randomUUID()
    for (const [name, value] of Object.entries({ username, email: username + '@example.invalid', password, confirmPassword: password })) {
      const field = form.elements.namedItem(name)
      if (field instanceof HTMLInputElement) field.value = value
    }
    setErrors({})
    setFailure(null)
  }

  return <AuthLayout inlineDemoNotice>
    <form className="login-form" onSubmit={submit} noValidate>
      <h1 ref={heading} tabIndex={-1}>Create your account</h1>
      <div className="auth-labelled-action">
      <LabelledInput label="Username" {...field('username')} autoComplete="username" placeholder="Your username" />
      {isLocalMock && <button className="auth-fill-demo" type="button" disabled={submitting} onClick={event => fillDemo(event.currentTarget.form)}>Fill demo data</button>}
      </div>
      {fieldError('username')}
      <LabelledInput label="Email" {...field('email')} type="email" autoComplete="email" placeholder="you@example.com" />
      {fieldError('email')}
      <PasswordField label="Password" {...field('password')} autoComplete="new-password" maxLength={1024} placeholder="At least 15 characters" />
      {fieldError('password')}
      {!errors.password && <p id="register-password-hint" className="muted auth-field-hint">Use at least 15 characters.</p>}
      <PasswordField label="Confirm password" {...field('confirmPassword')} autoComplete="new-password" maxLength={1024} placeholder="Re-enter your password" />
      {fieldError('confirmPassword')}
      {failure && <Feedback className="error" kind="alert">{failure}</Feedback>}
      <button className="primary" type="submit" disabled={submitting || remaining > 0} aria-busy={submitting}>{submitting && <PendingIndicator />}{submitting ? 'Creating account…' : remaining > 0 ? `Try again in ${remaining}s` : 'Create account'}</button>
      <Feedback className="auth-submission-status" kind="status">{submitting ? 'Creating account…' : ''}</Feedback>
      <AuthDemoNotice />
      <div className="auth-account-prompt"><span>Already have an account?</span>{signIn}</div>
    </form>
  </AuthLayout>
}
