import { useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../api'
import { decodeSession, type Session, type SessionState } from './session'
import { connectSessionSync } from './session-sync'
import { clearEditorDraftsExcept } from '../workflows/editor/draft-recovery'

/** One session lifecycle for API restore, explicit sign-in/out and unauthorized responses. */
export function useSession(onRestored: () => void) {
  const [state, setState] = useState<SessionState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const restoreRequest = useRef<AbortController | null>(null)
  const sync = useRef<ReturnType<typeof connectSessionSync> | null>(null)

  useEffect(() => {
    function invalidate() {
      restoreRequest.current?.abort()
      api.reset()
      setState(previous => ({
        status: 'guest',
        notice: previous.status === 'authenticated' ? 'Your session ended. Sign in to continue.' : undefined,
      }))
    }
    const connection = connectSessionSync(change => {
      if (change === 'logout') clearEditorDraftsExcept(null)
      restoreRequest.current?.abort()
      api.reset()
      setState({ status: 'loading' })
      setAttempt(previous => previous + 1)
    })
    sync.current = connection
    window.addEventListener('visual-cloud:auth-required', invalidate)
    return () => {
      window.removeEventListener('visual-cloud:auth-required', invalidate)
      connection.close()
      sync.current = null
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    restoreRequest.current = controller
    void api.request('auth', '/auth/session', decodeSession, { signal: controller.signal })
      .then(session => {
        if (controller.signal.aborted) return
        clearEditorDraftsExcept(session.user.id)
        setState({ status: 'authenticated', session })
        onRestored()
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        if (error instanceof ApiError && error.code === 'AUTH_REQUIRED') return
        setState({ status: 'unavailable', message: error instanceof ApiError ? error.message : 'Could not restore the session.' })
      })
    return () => {
      controller.abort()
      if (restoreRequest.current === controller) restoreRequest.current = null
    }
  }, [attempt, onRestored])

  async function signOut() {
    await api.requestNoContent('auth', '/auth/logout', { method: 'POST' })
    clearEditorDraftsExcept(null)
    api.reset()
    setState({ status: 'guest' })
    sync.current?.publish('logout')
  }

  function signedIn(session: Session) {
    clearEditorDraftsExcept(session.user.id)
    api.reset()
    setState({ status: 'authenticated', session })
    sync.current?.publish('login')
  }

  function retry() {
    setState({ status: 'loading' })
    setAttempt(previous => previous + 1)
  }

  return { state, signOut, signedIn, retry }
}
