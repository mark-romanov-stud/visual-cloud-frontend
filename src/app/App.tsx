import { AuthLayout } from '../auth/AuthLayout'
import { SignIn } from '../auth/SignIn'
import type { Session } from '../auth/session'
import { useSession } from '../auth/useSession'
import { Feedback } from '../shared/ui'
import { getPath, move, useLocationPath } from './location'
import { RegistrationRoute, routeAvailability, validReturnPath } from './routes'
import { Workspace } from './Workspace'
import { Link } from './Link'

function restoreLocation() {
  if (getPath() === '/login' || getPath() === '/') move('/workflows', true)
}

export function App() {
  const path = useLocationPath()
  const { state, signOut, signedIn, retry } = useSession(restoreLocation)

  async function finishSignOut() {
    await signOut()
    move('/login', true)
  }

  function finishSignIn(session: Session) {
    signedIn(session)
    if (!validReturnPath(getPath())) move('/workflows', true)
  }

  if (state.status === 'authenticated') {
    return <Workspace session={state.session} path={path} signOut={finishSignOut} />
  }
  if (state.status === 'guest') {
    if (routeAvailability.registration && path === '/register') return <RegistrationRoute />
    return <SignIn notice={state.notice} registerLink={routeAvailability.registration ? <Link to="/register">Create demo account</Link> : undefined} onSuccess={finishSignIn} />
  }
  if (state.status === 'unavailable') return <AuthLayout>
    <section className="login-form">
      <h1>Service unavailable</h1><Feedback kind="alert" className="error">{state.message}</Feedback>
      <button onClick={retry}>Try again</button>
    </section>
  </AuthLayout>
  return <AuthLayout>
    <Feedback className="login-form muted" kind="status">Restoring session…</Feedback>
  </AuthLayout>
}
