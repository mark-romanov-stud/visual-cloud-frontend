import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { ApiError, api, isLocalMock } from '../api'
import { Diagnostic, Feedback, LabelledInput } from '../shared/ui'
import { AuthDemoNotice, AuthLayout } from './AuthLayout'
import { PasswordField } from './PasswordField'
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

  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    setSubmitting(true)
    setFailure(null)
    try {
      const next = await api.request('auth', '/auth/login', decodeSession, { ...api.json({ email, password }), signal: controller.signal })
      if (!controller.signal.aborted) onSuccess(next)
    } catch (error) {
      if (!controller.signal.aborted) {
        if (error instanceof ApiError && error.status === 403 && error.code === 'EMAIL_VERIFICATION_REQUIRED' && onVerificationRequired) {
          setPassword('')
          onVerificationRequired(email.trim().toLowerCase())
        } else setFailure(error instanceof ApiError ? error : new ApiError(0, 'NETWORK_ERROR', 'Could not sign in.'))
      }
    } finally {
      request.current = null
      if (!controller.signal.aborted) setSubmitting(false)
    }
  }

  const invalid = failure?.code === 'INVALID_CREDENTIALS'
  return <AuthLayout showMode={isLocalMock} inlineDemoNotice>
    <form className="login-form" onSubmit={submit} aria-busy={submitting}>
      <h1>Welcome back</h1>
      {notice && <Feedback className="muted" kind="status">{notice}</Feedback>}
      <div className="auth-labelled-action">
      <LabelledInput label="Email" id="email" type="email" autoComplete="username" required disabled={submitting}
        value={email} placeholder="you@example.com" onChange={(event) => setEmail(event.currentTarget.value)}
        aria-invalid={invalid} aria-describedby={invalid ? 'login-error' : undefined} />
      {isLocalMock && !submitting && <button className="auth-fill-demo" type="button" onClick={() => {
        setEmail('demo@example.test')
        setPassword('demo-password')
        setFailure(null)
      }}>Fill demo data</button>}
      </div>
      <PasswordField label="Password" id="password" autoComplete="current-password" required disabled={submitting}
        labelAction={!submitting && forgotPasswordLink}
        value={password} placeholder="Enter your password" onChange={(event) => setPassword(event.currentTarget.value)}
        aria-invalid={invalid} aria-describedby={invalid ? 'login-error' : undefined} />
      {failure && <Feedback id="login-error" className="error" kind="alert">
        {invalid ? 'Email or password is incorrect.' : failure.message}
        {failure.correlationId && !invalid && <Diagnostic id={failure.correlationId} />}
      </Feedback>}
      <button className="primary" type="submit" disabled={submitting}>
        {submitting ? 'Signing in…' : 'Sign in'}
      </button>
      <AuthDemoNotice />
      {!submitting && registerLink && <div className="auth-account-prompt">
        <span>Don’t have an account?</span>{registerLink}
      </div>}
    </form>
  </AuthLayout>
}
