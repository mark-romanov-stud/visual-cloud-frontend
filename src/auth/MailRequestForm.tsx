import { useRef, useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Feedback, LabelledInput, PendingIndicator } from '../shared/ui'
import { isLocalMock, isMock } from '../api'
import { LocalDemoMailButton } from './LocalDemoMailButton'
import { AuthDemoNotice, AuthLayout, AuthStatusIcon } from './AuthLayout'
import { requestPasswordReset, resendVerification } from './mail-api'
import { describeMailFailure, isValidEmail, mailPauseSeconds } from './mail-model'
import { useCooldown } from './useCooldown'
import { useMailAction } from './useMailAction'

const verificationMessage = 'If this address is awaiting verification, an email will be sent.'
const resetMessage = 'If recovery is available for this address, an email will be sent.'

export function MailRequestForm({ kind, initialEmail = '', initiated = false, back, alternate, initialFailure }: {
  kind: 'verification' | 'reset'
  initialEmail?: string
  initiated?: boolean
  back: ReactNode
  alternate?: ReactNode
  initialFailure?: string
}) {
  const [email, setEmail] = useState(initialEmail)
  const [accepted, setAccepted] = useState(initiated)
  const [failure, setFailure] = useState(initialFailure)
  const [invalidEmail, setInvalidEmail] = useState(false)
  const { remaining, start } = useCooldown(initiated ? mailPauseSeconds : 0)
  const { busy, submit } = useMailAction()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  const verification = kind === 'verification'
  const localMailbox = isLocalMock && !isMock && accepted

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (remaining || busy) return
    const normalizedEmail = email.trim().toLowerCase()
    setFailure(undefined)
    const valid = isValidEmail(normalizedEmail)
    setInvalidEmail(!valid)
    if (!valid) {
      event.currentTarget.querySelector<HTMLInputElement>('#mail-request-email')?.focus()
      return
    }
    void submit(signal => (verification ? resendVerification : requestPasswordReset)(normalizedEmail, signal), () => {
      setAccepted(true)
      start(mailPauseSeconds)
    }, error => {
      const problem = describeMailFailure(error, 'request')
      if (problem.kind === 'invalid-input') setInvalidEmail(true)
      else setFailure(problem.message)
      if (problem.kind === 'rate-limited') start(problem.seconds)
    })
  }
  return <AuthLayout inlineDemoNotice brand={verification && (accepted || initialEmail) ? <AuthStatusIcon kind="mail" /> : undefined}>
    <form className="login-form" onSubmit={send} noValidate>
      <h1 ref={heading} tabIndex={-1}>{accepted || verification && initialEmail ? 'Check your email' : verification ? 'Verify your email' : 'Reset your password'}</h1>
      {accepted
        ? <Feedback kind="status" className="auth-description">{localMailbox ? 'If a local synthetic message exists, you can open it in this browser.' : verification ? verificationMessage : resetMessage}</Feedback>
        : <p className="muted auth-description">{verification ? 'An email address must be verified before signing in.' : 'Enter your email address to request a password reset link.'}</p>}
      <div className="auth-labelled-action">
      <LabelledInput label="Email" id="mail-request-email" type="email" autoComplete="email" required disabled={busy}
        value={email} placeholder="you@example.com" onChange={event => { setEmail(event.currentTarget.value); setInvalidEmail(false); setAccepted(false); setFailure(undefined) }}
        aria-invalid={invalidEmail} aria-describedby={invalidEmail ? 'mail-request-invalid' : undefined} />
      {isLocalMock && !verification && <button className="auth-fill-demo" type="button" disabled={busy} onClick={() => { setEmail('demo@example.test'); setInvalidEmail(false); setAccepted(false); setFailure(undefined) }}>Fill demo data</button>}
      </div>
      {invalidEmail && <Feedback id="mail-request-invalid" kind="alert" className="error">Enter a valid email address.</Feedback>}
      {failure && <Feedback kind="alert" className="error">{failure}</Feedback>}
      {localMailbox && <LocalDemoMailButton key={email + kind} kind={kind} email={email}/>}
      <button className={localMailbox ? "auth-secondary-mail" : "primary"} type="submit" disabled={busy || remaining > 0} aria-busy={busy}>
        {busy && <PendingIndicator />}
        {busy ? 'Sending…' : remaining > 0 ? `Send again in ${remaining}s` : accepted ? 'Send again' : verification ? 'Send email' : 'Send reset link'}
      </button>
      <Feedback className="auth-submission-status" kind="status">{busy ? 'Sending…' : ''}</Feedback>
      <AuthDemoNotice />
      {back}
      {alternate}
    </form>
  </AuthLayout>
}
