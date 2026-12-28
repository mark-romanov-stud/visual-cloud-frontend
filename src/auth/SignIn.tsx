import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { ApiError, api, isLocalMock } from '../api'
import { Diagnostic, Feedback, LabelledInput, PendingIndicator } from '../shared/ui'
import { AuthDemoNotice, AuthLayout } from './AuthLayout'
import { PasswordField } from './PasswordField'
import { isValidEmail, mailPauseSeconds, retryAfterSeconds } from './mail-model'
import { useCooldown } from './useCooldown'
import { decodeSession, type Session } from './session'

export function SignIn({ notice, registerLink, forgotPasswordLink, onSuccess, onVerificationRequired }: {
  notice?: string
  registerLink?: ReactNode
  forgotPasswordLink?: ReactNode
  onVerificationRequired?: (email: string) => void
  onSuccess: (session: Session) => void
}) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [failure, setFailure] = useState<ApiError | null>(null)
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({})
  const { remaining, start } = useCooldown()
  const emailField = useRef<HTMLInputElement>(null)
  const passwordField = useRef<HTMLInputElement>(null)

  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (request.current || remaining > 0) return
    const errors = {
      email: isValidEmail(email.trim()) ? undefined : 'Enter a valid email address.',
      password: password ? undefined : 'Enter your password.',
    }
    setFieldErrors(errors)
    setFailure(null)
    if (errors.email || errors.password) {
      (errors.email ? emailField : passwordField).current?.focus()
      return
    }
    const controller = new AbortController()
    request.current = controller
    setSubmitting(true)
    setFailure(null)
    try {
      const next = await api.request('auth', '/auth/login', decodeSession, { ...api.json({ email: email.trim(), password }), signal: controller.signal })
      if (!controller.signal.aborted) onSuccess(next)
    } catch (error) {
      if (!controller.signal.aborted) {
        if (error instanceof ApiError && error.status === 403 && error.code === 'EMAIL_VERIFICATION_REQUIRED' && onVerificationRequired) {
          setPassword('')
          onVerificationRequired(email.trim().toLowerCase())
        } else {
          setFailure(error instanceof ApiError ? error : new ApiError(0, 'NETWORK_ERROR', 'Could not sign in.'))
          if (error instanceof ApiError && error.status === 429) start(retryAfterSeconds(error.retryAfter) ?? mailPauseSeconds)
        }
      }
    } finally {
      request.current = null
      if (!controller.signal.aborted) setSubmitting(false)
    }
  }

  const invalid = failure?.code === 'INVALID_CREDENTIALS'
  return <AuthLayout showMode={isLocalMock} inlineDemoNotice>
    <form className="login-form" onSubmit={submit} noValidate>
      <h1>Welcome back</h1>
      {notice && <Feedback className="muted" kind="status">{notice}</Feedback>}
      <div className="auth-labelled-action">
      <LabelledInput ref={emailField} label="Email" id="email" type="email" autoComplete="username" required disabled={submitting}
        value={email} placeholder="you@example.com" onChange={(event) => { setEmail(event.currentTarget.value); setFieldErrors(previous => ({ ...previous, email: undefined })); setFailure(null) }}
        aria-invalid={invalid || Boolean(fieldErrors.email)} aria-describedby={fieldErrors.email ? 'login-email-error' : invalid ? 'login-error' : undefined} />
      {isLocalMock && <button className="auth-fill-demo" type="button" disabled={submitting} onClick={() => {
        setEmail('demo@example.test')
        setPassword('demo-password')
        setFailure(null)
        setFieldErrors({})
      }}>Fill demo data</button>}
      </div>
      {fieldErrors.email && <Feedback id="login-email-error" className="error" kind="alert">{fieldErrors.email}</Feedback>}
      <PasswordField ref={passwordField} label="Password" id="password" autoComplete="current-password" required disabled={submitting}
        labelAction={forgotPasswordLink}
        value={password} placeholder="Enter your password" onChange={(event) => { setPassword(event.currentTarget.value); setFieldErrors(previous => ({ ...previous, password: undefined })); setFailure(null) }}
        aria-invalid={invalid || Boolean(fieldErrors.password)} aria-describedby={fieldErrors.password ? 'login-password-error' : invalid ? 'login-error' : undefined} />
      {fieldErrors.password && <Feedback id="login-password-error" className="error" kind="alert">{fieldErrors.password}</Feedback>}
      {failure && <Feedback id="login-error" className="error" kind="alert">
        {invalid ? 'Email or password is incorrect.' : failure.status === 429 ? 'Too many sign-in attempts. Please wait before trying again.'
          : failure.status === 403 ? 'Sign-in is not available from this address. Open the official application and try again.'
            : failure.status === 404 ? 'Sign-in is currently unavailable. Try again later.' : failure.message}
        {failure.correlationId && !invalid && <Diagnostic id={failure.correlationId} />}
      </Feedback>}
      <button className="primary" type="submit" disabled={submitting || remaining > 0} aria-busy={submitting}>
        {submitting && <PendingIndicator />}
        {submitting ? 'Signing in…' : remaining > 0 ? `Try again in ${remaining}s` : 'Sign in'}
      </button>
      <Feedback className="auth-submission-status" kind="status">{submitting ? 'Signing in…' : ''}</Feedback>
      <AuthDemoNotice />
      {registerLink && <div className="auth-account-prompt">
        <span>Don’t have an account?</span>{registerLink}
      </div>}
    </form>
  </AuthLayout>
}
