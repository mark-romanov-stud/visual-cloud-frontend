import { useEffect, useState } from 'react'
import { isMock } from '../api'
import { AuthLayout } from '../auth/AuthLayout'
import { Registration } from '../auth/Registration'
import { MailRequestForm } from '../auth/MailRequestForm'
import { usePasswordResetAvailability } from '../auth/usePasswordResetAvailability'
import { SignIn } from '../auth/SignIn'
import type { Session } from '../auth/session'
import { useRegistrationAvailability } from '../auth/useRegistrationAvailability'
import { Feedback } from '../shared/ui'
import { Link } from './Link'
import { move } from './location'
import { DemoRegistrationRoute, routeAvailability } from './routes'

/** Guest-only routes; connected registration is advertised independently of session capabilities. */
export function GuestAuth({ path, notice, onSignIn }: { path: string; notice?: string; onSignIn: (session: Session) => void }) {
  const availability = useRegistrationAvailability()
  const reset = usePasswordResetAvailability()
  const [verification, setVerification] = useState<{ email: string; initiated: boolean; path: string } | null>(null)
  useEffect(() => {
    if (verification && verification.path !== path) setVerification(null)
  }, [path, verification])
  const demo = routeAvailability.registration
  const enabled = !isMock && availability === 'enabled'
  if (verification?.path === path) return <MailRequestForm kind="verification" initialEmail={verification.email} initiated={verification.initiated}
    back={<button type="button" onClick={() => setVerification(null)}>Back to sign in</button>} />
  if (path === '/register') {
    if (demo) return <DemoRegistrationRoute />
    if (enabled) return <Registration signIn={<Link to="/login">Back to sign in</Link>} onSuccess={email => {
      setVerification({ email, initiated: true, path: '/login' })
      move('/login', true)
    }} />
    if (!isMock && availability === 'loading') return <AuthLayout>
      <section className="login-form"><Feedback kind="status">Checking registration availability…</Feedback>
        <Link to="/login">Back to sign in</Link></section>
    </AuthLayout>
  }
  return <SignIn key={path} notice={notice}
    forgotPasswordLink={reset === 'enabled' ? <Link to="/forgot-password">Forgot your password?</Link> : undefined}
    onVerificationRequired={!isMock ? email => setVerification({ email, initiated: false, path }) : undefined}
    registerLink={enabled || demo ? <Link to="/register">{demo ? 'Create demo account' : 'Create an account'}</Link> : undefined}
    onSuccess={onSignIn} />
}
