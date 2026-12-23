import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { isDemo } from '../api'
import type { RegistrationLayoutField } from '../contracts/proposed'

const fieldIds = {
  email: 'demo-email',
  username: 'demo-username',
  password: 'demo-password',
  confirm_password: 'demo-confirm-password',
} satisfies Record<RegistrationLayoutField, string>

export default function Registration({ brand, signIn }: { brand: ReactNode; signIn: ReactNode }) {
  const [preview, setPreview] = useState(false)
  const [mismatch, setMismatch] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const password = useRef<HTMLInputElement>(null)
  const confirmation = useRef<HTMLInputElement>(null)

  useEffect(() => { heading.current?.focus() }, [preview])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (password.current?.value !== confirmation.current?.value) {
      setMismatch(true)
      confirmation.current?.focus()
      return
    }
    event.currentTarget.reset()
    setPreview(true)
  }

  return <main className="login">
    <header className="login-brand">{brand}<span className="mode">{isDemo ? 'Interactive demo' : 'Local demo'}</span></header>
    {preview
      ? <section className="login-form">
        <h1 ref={heading} tabIndex={-1}>Demo workspace</h1>
        <p>No workflows yet.</p>
        <p className="muted">Preview of a new workspace. No account was created.</p>
        {signIn}
      </section>
      : <form className="login-form" onSubmit={submit} autoComplete="off">
        <h1 ref={heading} tabIndex={-1}>Registration demo</h1>
        <p className="muted">Use fictional values only. This preview does not create an account.</p>
        <label htmlFor={fieldIds.email}>Email</label>
        <input id={fieldIds.email} inputMode="email" required />
        <label htmlFor={fieldIds.username}>Username</label>
        <input id={fieldIds.username} required />
        <label htmlFor={fieldIds.password}>Password</label>
        <input id={fieldIds.password} ref={password} type="password" autoComplete="new-password" required
          onChange={() => setMismatch(false)} />
        <label htmlFor={fieldIds.confirm_password}>Confirm password</label>
        <input id={fieldIds.confirm_password} ref={confirmation} type="password" autoComplete="new-password" required
          aria-invalid={mismatch} aria-describedby={mismatch ? 'demo-password-error' : undefined}
          onChange={() => setMismatch(false)} />
        {mismatch && <p id="demo-password-error" className="error" role="alert">Passwords do not match.</p>}
        <button className="primary" type="submit">Preview empty workspace</button>
        {signIn}
      </form>}
  </main>
}
