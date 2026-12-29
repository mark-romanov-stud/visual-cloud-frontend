import { lazy, Suspense } from 'react'
import { isMock } from '../api'
import { isPublicMailPath } from '../auth/mail-link'
import { AuthLayout } from '../auth/AuthLayout'
import type { Session } from '../auth/session'
import { useSession } from '../auth/useSession'
import { Feedback, StructuralSkeleton } from '../shared/ui'
import { clearCurrentHistoryPaging } from '../history/paging-state'
import { getPath, move, useLocationPath } from './location'
import { validReturnPath } from './routes'
import { Workspace } from './Workspace'

const PublicMailRoute = lazy(() => import('./PublicMailRoute').then(module => ({ default: module.PublicMailRoute })))
const GuestAuth = lazy(() => import('./GuestAuth').then(module => ({ default: module.GuestAuth })))

function AuthLoading() {
  return <AuthLayout><div className="login-form"><StructuralSkeleton label="Loading…" rows={3} /></div></AuthLayout>
}

function restoreLocation() {
  if (getPath() === '/login' || getPath() === '/register' || getPath() === '/') move('/workflows', true)
}

export function App() {
  const path = useLocationPath()
  if (!isMock && isPublicMailPath(path)) return <Suspense fallback={<AuthLoading />}><PublicMailRoute key={path} path={path} /></Suspense>
  return <SessionApp path={path} />
}

function SessionApp({ path }: { path: string }) {
  const { state, signOut, signedIn, retry, updateProfile } = useSession(restoreLocation, clearCurrentHistoryPaging)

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
    return <Suspense fallback={<AuthLoading />}><GuestAuth path={path} notice={state.notice} onSignIn={finishSignIn} /></Suspense>
  }
  if (state.status === 'unavailable') return <AuthLayout>
    <section className="login-form">
      <h1>Service unavailable</h1><Feedback kind="alert" className="error">{state.message}</Feedback>
      <button onClick={retry}>Try again</button>
    </section>
  </AuthLayout>
  return <AuthLayout>
    <div className="login-form"><StructuralSkeleton label="Restoring session…" rows={3} /></div>
  </AuthLayout>
}
