import { useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../api'
import { decodeSession, type Session, type SessionState } from './session'
import { connectSessionSync } from './session-sync'
import { readProfileSession, saveProfile, type ProfileUpdater } from '../profile/api'
import { clearEditorDraftsExcept } from '../workflows/editor/draft-recovery'

/** One session lifecycle for API restore, explicit sign-in/out and unauthorized responses. */
export function useSession(onRestored: () => void, onSessionBoundary: () => void) {
  const [state, setState] = useState<SessionState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const restoreRequest = useRef<AbortController | null>(null)
  const sync = useRef<ReturnType<typeof connectSessionSync> | null>(null)
  const generation = useRef(0)
  const activeOwner = useRef<string | null>(null)
  const profilePending = useRef(false)
  const profileOperation = useRef<symbol | null>(null)

  // A new/invalidated session must never accept an older profile response.
  function changeOwner(owner: string | null) {
    generation.current += 1
    activeOwner.current = owner
    profilePending.current = false
    profileOperation.current = null
  }

  useEffect(() => {
    function invalidate() {
      onSessionBoundary()
      changeOwner(null)
      restoreRequest.current?.abort()
      api.reset()
      setState(previous => ({
        status: 'guest',
        notice: previous.status === 'authenticated' ? 'Your session ended. Sign in to continue.' : undefined,
      }))
    }
    const connection = connectSessionSync(change => {
      if (change === 'logout') clearEditorDraftsExcept(null)
      if (change === 'logout' || change === 'login') onSessionBoundary()
      changeOwner(null)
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
  }, [onSessionBoundary])

  useEffect(() => {
    const controller = new AbortController()
    restoreRequest.current = controller
    void api.request('auth', '/auth/session', decodeSession, { signal: controller.signal })
      .then(session => {
        if (controller.signal.aborted) return
        clearEditorDraftsExcept(session.user.id)
        changeOwner(session.user.id)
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
    onSessionBoundary()
    clearEditorDraftsExcept(null)
    changeOwner(null)
    api.reset()
    setState({ status: 'guest' })
    sync.current?.publish('logout')
  }

  function signedIn(session: Session) {
    onSessionBoundary()
    clearEditorDraftsExcept(session.user.id)
    changeOwner(session.user.id)
    api.reset()
    setState({ status: 'authenticated', session })
    sync.current?.publish('login')
  }

  const updateProfile: ProfileUpdater = async (ownerId, changes, signal) => {
    const stamp = generation.current
    const assertCurrent = () => {
      signal.throwIfAborted()
      if (generation.current !== stamp || activeOwner.current !== ownerId) {
        throw new DOMException('The session changed.', 'AbortError')
      }
    }
    assertCurrent()
    if (state.status !== 'authenticated' || state.session.user.id !== ownerId || !state.session.capabilities.profileEditing) {
      throw new DOMException('The session does not allow profile editing.', 'AbortError')
    }
    if (profileOperation.current) throw new Error('A profile update is already pending.')
    const operation = Symbol()
    profileOperation.current = operation

    function replaceSession(session: Session) {
      assertCurrent()
      if (session.user.id !== ownerId) {
        // Do not display another user's session from an unexpected reply.
        window.dispatchEvent(new Event('visual-cloud:auth-required'))
        throw new DOMException('The session changed.', 'AbortError')
      }
      profilePending.current = false
      // Replace the full response, so omitted profile fields correctly reset.
      setState(previous => previous.status === 'authenticated' && previous.session.user.id === ownerId
        ? { status: 'authenticated', session } : previous)
    }

    async function reconcile() {
      try {
        const session = await readProfileSession(signal)
        replaceSession(session)
        return { kind: 'reconciled' as const, session }
      } catch {
        assertCurrent()
        throw new Error('Could not confirm the previous save. Your edits are preserved. Save again to check the latest profile before retrying.')
      }
    }

    try {
      // If reconciliation previously failed or the dialog was abandoned, read
      // first. Never automatically replay an ambiguous write.
      if (profilePending.current) return await reconcile()
      profilePending.current = true
      try {
        const session = await saveProfile(changes, signal)
        replaceSession(session)
        return { kind: 'saved', session }
      } catch (error) {
        assertCurrent()
        if (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408) {
          profilePending.current = false
          throw error
        }
        // Lost/malformed response or service failure: check authoritative state.
        return await reconcile()
      }
    } finally {
      if (profileOperation.current === operation) profileOperation.current = null
    }
  }

  function retry() {
    setState({ status: 'loading' })
    setAttempt(previous => previous + 1)
  }

  return { state, signOut, signedIn, retry, updateProfile }
}
