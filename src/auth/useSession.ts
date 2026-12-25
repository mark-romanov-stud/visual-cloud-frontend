import { useEffect, useState } from 'react'
import { api, ApiError } from '../api'
import { decodeSession, type Session, type SessionState } from './session'

/** One session lifecycle for API restore, explicit sign-in/out and unauthorized responses. */
export function useSession(onRestored: () => void) {
  const [state, setState] = useState<SessionState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    function invalidate() {
      api.reset()
      setState(previous => ({
        status: 'guest',
        notice: previous.status === 'authenticated' ? 'Your session ended. Sign in to continue.' : undefined,
      }))
    }
    window.addEventListener('visual-cloud:auth-required', invalidate)
    return () => window.removeEventListener('visual-cloud:auth-required', invalidate)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void api.request('auth', '/auth/session', decodeSession, { signal: controller.signal })
      .then(session => {
        if (controller.signal.aborted) return
        setState({ status: 'authenticated', session })
        onRestored()
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        if (error instanceof ApiError && error.code === 'AUTH_REQUIRED') return
        setState({ status: 'unavailable', message: error instanceof ApiError ? error.message : 'Could not restore the session.' })
      })
    return () => controller.abort()
  }, [attempt, onRestored])

  async function signOut() {
    await api.request('auth', '/auth/logout', () => null, { method: 'POST' })
    api.reset()
    setState({ status: 'guest' })
  }

  function signedIn(session: Session) {
    api.reset()
    setState({ status: 'authenticated', session })
  }

  function retry() {
    setState({ status: 'loading' })
    setAttempt(previous => previous + 1)
  }

  return { state, signOut, signedIn, retry }
}
