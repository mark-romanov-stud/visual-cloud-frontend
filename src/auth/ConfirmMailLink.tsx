import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { api } from '../api'
import { Feedback, PendingIndicator } from '../shared/ui'
import { AuthDemoNotice, AuthLayout, AuthStatusIcon } from './AuthLayout'
import { PasswordField } from './PasswordField'
import { confirmPasswordReset, confirmVerification } from './mail-api'
import { describeMailFailure, passwordValidation } from './mail-model'
import { MailRequestForm } from './MailRequestForm'
import { broadcastSessionRevalidation } from './session-sync'
import { useCooldown } from './useCooldown'
import { useMailAction } from './useMailAction'

export function ConfirmMailLink({ kind, token, discardToken, back, signIn, requestResetLink }: {
  kind: 'verification' | 'reset'
  token: string | null
  discardToken: () => void
  back: ReactNode
  signIn: ReactNode
  requestResetLink: ReactNode
}) {
  const [complete, setComplete] = useState(false)
  const [failure, setFailure] = useState<string>()
  const [passwordError, setPasswordError] = useState<string>()
  const [repeatError, setRepeatError] = useState<string>()
  const { busy, submit } = useMailAction()
  const { remaining, start } = useCooldown()
  const heading = useRef<HTMLHeadingElement>(null)
  const reset = kind === 'reset'
  useEffect(() => { heading.current?.focus() }, [complete, token])

  function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token || busy || remaining > 0) return
    const form = event.currentTarget
    const data = new FormData(form)
    const password = String(data.get('password') ?? '')
    const repeat = String(data.get('repeat') ?? '')
    setFailure(undefined)
    if (reset) {
      const invalid = passwordValidation(password)
      const mismatch = password !== repeat || !repeat
      setPasswordError(invalid)
      setRepeatError(mismatch ? 'Passwords do not match.' : undefined)
      if (invalid || mismatch) {
        form.querySelector<HTMLInputElement>(invalid ? '#reset-password' : '#reset-password-repeat')?.focus()
        return
      }
    }
    void submit(signal => reset ? confirmPasswordReset(token, password, signal) : confirmVerification(token, signal), () => {
      form.reset()
      discardToken()
      setComplete(true)
      if (reset) {
        api.reset()
        broadcastSessionRevalidation()
      }
    }, error => {
      const problem = describeMailFailure(error, reset ? 'reset' : 'verify')
      setFailure(problem.message)
      if (problem.kind === 'invalid-link') { form.reset(); discardToken() }
      if (problem.kind === 'rate-limited') start(problem.seconds)
    })
  }

  if (complete) return <AuthLayout brand={<AuthStatusIcon kind="success" />}>
    <section className="login-form">
      <h1 ref={heading} tabIndex={-1}>{reset ? 'Password changed' : 'Email confirmed'}</h1>
      <Feedback kind="status">{reset ? 'Sign in with your new password.' : 'Your email is verified. You can now sign in.'}</Feedback>
      {signIn}
    </section>
  </AuthLayout>
  if (!token) {
    if (!reset) return <MailRequestForm kind="verification" back={back} initialFailure={failure ?? 'This link is missing or invalid. Request a new email.'} />
    return <AuthLayout>
      <section className="login-form">
        <h1 ref={heading} tabIndex={-1}>Reset your password</h1>
        <Feedback kind="alert" className="error">{failure ?? 'This link is missing or invalid. Request a new link.'}</Feedback>
        {requestResetLink}
        {back}
      </section>
    </AuthLayout>
  }
  return <AuthLayout inlineDemoNotice brand={!reset ? <AuthStatusIcon kind="mail" /> : undefined}>
    <form className="login-form" onSubmit={confirm} noValidate>
      <h1 ref={heading} tabIndex={-1}>{reset ? 'Set a new password' : 'Confirm your email'}</h1>
      {!reset && <p className="muted auth-description">Confirm this address to activate email sign-in.</p>}
      {reset && <>
        <PasswordField label="New password" id="reset-password" name="password" autoComplete="new-password" required placeholder="At least 15 characters"
          disabled={busy} maxLength={1024} onChange={() => setPasswordError(undefined)}
          aria-invalid={Boolean(passwordError)} aria-describedby={passwordError ? 'reset-password-error' : 'reset-password-hint'} />
        {passwordError && <Feedback id="reset-password-error" kind="alert" className="error">{passwordError}</Feedback>}
        {!passwordError && <p id="reset-password-hint" className="muted auth-field-hint">Use at least 15 characters.</p>}
        <PasswordField label="Confirm password" id="reset-password-repeat" name="repeat" autoComplete="new-password" required placeholder="Re-enter your password"
          disabled={busy} maxLength={1024} onChange={() => setRepeatError(undefined)}
          aria-invalid={Boolean(repeatError)} aria-describedby={repeatError ? 'reset-password-repeat-error' : undefined} />
        {repeatError && <Feedback id="reset-password-repeat-error" kind="alert" className="error">{repeatError}</Feedback>}
      </>}
      {failure && <Feedback kind="alert" className="error">{failure}</Feedback>}
      <button className="primary" type="submit" disabled={busy || remaining > 0} aria-busy={busy}>{busy && <PendingIndicator />}{busy ? 'Submitting…'
        : remaining > 0 ? `Try again in ${remaining}s` : reset ? 'Save password' : 'Confirm email'}</button>
      <Feedback className="auth-submission-status" kind="status">{busy ? 'Submitting…' : ''}</Feedback>
      <AuthDemoNotice />
      {back}
      {reset && requestResetLink}
    </form>
  </AuthLayout>
}
