import { useEffect, useState } from 'react'
import { Link } from './Link'
import { Feedback } from '../shared/ui'
import { AuthLayout } from '../auth/AuthLayout'
import { ConfirmMailLink } from '../auth/ConfirmMailLink'
import { MailRequestForm } from '../auth/MailRequestForm'
import { consumeMailLink, mailLinkChanged, type MailLinkPath, type PublicMailPath } from '../auth/mail-link'
import { usePasswordResetAvailability } from '../auth/usePasswordResetAvailability'

function ForgotPassword() {
  const availability = usePasswordResetAvailability()
  if (availability === 'enabled') return <MailRequestForm kind="reset"
    back={<Link to="/login">Back to sign in</Link>}
    alternate={<Link to="/verify-email">Verify your email</Link>} />
  return <AuthLayout>
    <section className="login-form">
      <h1>Forgot your password?</h1>
      <Feedback kind="status">{availability === 'loading' ? 'Checking password reset availability…' : 'Requesting a new password reset email is currently unavailable.'}</Feedback>
      <Link to="/login">Back to sign in</Link>
      <Link to="/verify-email">Verify your email</Link>
    </section>
  </AuthLayout>
}

function MailLinkRoute({ path }: { path: MailLinkPath }) {
  const [link, setLink] = useState(() => ({ token: consumeMailLink(path) ?? null, sequence: 0 }))
  useEffect(() => {
    function changed() {
      if (location.pathname !== path) return
      const token = consumeMailLink(path)
      if (token !== undefined) setLink(previous => ({ token, sequence: previous.sequence + 1 }))
    }
    window.addEventListener(mailLinkChanged, changed)
    changed()
    return () => window.removeEventListener(mailLinkChanged, changed)
  }, [path])
  return <ConfirmMailLink key={link.sequence} kind={path === '/verify-email' ? 'verification' : 'reset'} token={link.token}
    discardToken={() => setLink(previous => previous.sequence === link.sequence ? { ...previous, token: null } : previous)}
    back={<Link to="/login">Back to sign in</Link>} signIn={<Link to="/login">Sign in</Link>}
    requestResetLink={<Link to="/forgot-password">Request a new link</Link>} />
}

export function PublicMailRoute({ path }: { path: PublicMailPath }) {
  if (path === '/forgot-password') return <ForgotPassword />
  return <MailLinkRoute path={path} />
}
