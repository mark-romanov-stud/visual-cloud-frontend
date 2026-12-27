import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Feedback, LabelledInput } from '../shared/ui'
import { AuthLayout } from './AuthLayout'
import { registerAccount } from './registration-api'
import { registrationFailure, validateRegistration, type RegistrationErrors, type RegistrationField } from './registration-model'

export function Registration({ signIn, onSuccess }: { signIn: ReactNode; onSuccess: () => void }) {
  const [errors, setErrors] = useState<RegistrationErrors>({})
  const [failure, setFailure] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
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
    if (request.current) return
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
        onSuccess()
      }
    } catch (error) {
      if (!controller.signal.aborted) setFailure(registrationFailure(error))
    } finally {
      request.current = null
      if (!controller.signal.aborted) setSubmitting(false)
    }
  }

  return <AuthLayout>
    <form className="login-form" onSubmit={submit} noValidate aria-busy={submitting}>
      <h1 ref={heading} tabIndex={-1}>Create your account</h1>
      <LabelledInput label="Email" {...field('email')} type="email" autoComplete="email" />
      {fieldError('email')}
      <LabelledInput label="Username" {...field('username')} autoComplete="username" />
      {fieldError('username')}
      <LabelledInput label="Password" {...field('password')} type="password" autoComplete="new-password" minLength={15} />
      {fieldError('password')}
      <p className="muted">Use at least 15 characters.</p>
      <LabelledInput label="Confirm password" {...field('confirmPassword')} type="password" autoComplete="new-password" />
      {fieldError('confirmPassword')}
      {failure && <Feedback className="error" kind="alert">{failure}</Feedback>}
      <button className="primary" type="submit" disabled={submitting}>{submitting ? 'Creating account…' : 'Create account'}</button>
      {signIn}
    </form>
  </AuthLayout>
}
