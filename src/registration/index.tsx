import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { AuthLayout } from '../auth/AuthLayout'
import { PasswordField } from '../auth/PasswordField'
import { Feedback, LabelledInput } from '../shared/ui'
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

  return <AuthLayout brand={brand} showMode demoNotice="Interactive demo · Use fictional values only">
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
        <LabelledInput label="Username" id={fieldIds.username} placeholder="Your username" required />
        <LabelledInput label="Email" id={fieldIds.email} inputMode="email" placeholder="you@example.com" required />
        <PasswordField label="Password" id={fieldIds.password} ref={password} autoComplete="new-password" placeholder="Choose a password" required
          onChange={() => setMismatch(false)} />
        <PasswordField label="Confirm password" id={fieldIds.confirm_password} ref={confirmation} autoComplete="new-password" placeholder="Re-enter your password" required
          aria-invalid={mismatch} aria-describedby={mismatch ? 'demo-password-error' : undefined}
          onChange={() => setMismatch(false)} />
        {mismatch && <Feedback id="demo-password-error" className="error" kind="alert">Passwords do not match.</Feedback>}
        <button className="primary" type="submit">Preview empty workspace</button>
        {signIn}
      </form>}
  </AuthLayout>
}
