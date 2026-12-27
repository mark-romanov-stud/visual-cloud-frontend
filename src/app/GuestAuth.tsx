import { useState } from 'react'
import { isMock } from '../api'
import { AuthLayout } from '../auth/AuthLayout'
import { Registration } from '../auth/Registration'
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
  const [created, setCreated] = useState(false)
  const demo = routeAvailability.registration
  const enabled = !isMock && availability === 'enabled'
  if (path === '/register') {
    if (demo) return <DemoRegistrationRoute />
    if (enabled) return <Registration signIn={<Link to="/login">Back to sign in</Link>} onSuccess={() => {
      setCreated(true)
      move('/login', true)
    }} />
    if (!isMock && availability === 'loading') return <AuthLayout>
      <section className="login-form"><Feedback kind="status">Checking registration availability…</Feedback>
        <Link to="/login">Back to sign in</Link></section>
    </AuthLayout>
  }
  return <SignIn key={path} notice={created ? 'Account created. Sign in with your email and password.' : notice}
    registerLink={enabled || demo ? <Link to="/register">{demo ? 'Create demo account' : 'Create an account'}</Link> : undefined}
    onSuccess={onSignIn} />
}
