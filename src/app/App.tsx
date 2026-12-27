import { isMock } from '../api'
import { isPublicMailPath } from '../auth/mail-link'
import { PublicMailRoute } from './PublicMailRoute'
import { AuthLayout } from '../auth/AuthLayout'
import { GuestAuth } from './GuestAuth'
import type { Session } from '../auth/session'
import { useSession } from '../auth/useSession'
import { Feedback } from '../shared/ui'
import { getPath, move, useLocationPath } from './location'
import { validReturnPath } from './routes'
import { Workspace } from './Workspace'

function restoreLocation() {
  if (getPath() === '/login' || getPath() === '/register' || getPath() === '/') move('/workflows', true)
}

export function App() {
  const path = useLocationPath()
  if (!isMock && isPublicMailPath(path)) return <PublicMailRoute key={path} path={path} />
  return <SessionApp path={path} />
}

function SessionApp({ path }: { path: string }) {
  const { state, signOut, signedIn, retry, updateProfile } = useSession(restoreLocation)

  async function finishSignOut() {
    await signOut()
    move('/login', true)
  }

  function finishSignIn(session: Session) {
    signedIn(session)
    if (!validReturnPath(getPath())) move('/workflows', true)
  }

  if (state.status === 'authenticated') {
    return <Workspace session={state.session} path={path} signOut={finishSignOut} updateProfile={updateProfile} />
  }
  if (state.status === 'guest') {
    return <GuestAuth path={path} notice={state.notice} onSignIn={finishSignIn} />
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
