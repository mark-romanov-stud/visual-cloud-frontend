import { useEffect, useState } from 'react'
import { ApiError, isLocalMock } from '../api'
import type { Session } from '../auth/session'
import type { ProfileUpdater } from '../profile/api'
import { Feedback, ModeBadge } from '../shared/ui'
import { FocusedWorkspaceContext } from './FocusedWorkspaceSlot'
import { WorkspaceNavigation } from './WorkspaceNavigation'
import { WorkflowLibraryProvider } from '../workflows/WorkflowLibraryProvider'
import { move, requestNavigation } from './location'
import { historyAvailable } from '../history/availability'
import { resolveWorkspaceRoute, WorkspaceRouteView } from './routes'

export function Workspace({ session, path, signOut, updateProfile }: {
  session: Session; path: string; signOut: () => Promise<void>; updateProfile: ProfileUpdater
}) {
  const [collapsed, setCollapsed] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [error, setError] = useState('')
  const [acceptedRunId, setAcceptedRunId] = useState<string | null>(null)
  const route = resolveWorkspaceRoute(path,historyAvailable(session.capabilities))
  const research = route.kind === 'research'
  const focused = route.kind === 'editor' || route.kind === 'launch' || route.kind === 'run'
  const integratedMenu = focused

  useEffect(() => {
    if (acceptedRunId && path !== `/runs/${encodeURIComponent(acceptedRunId)}`) setAcceptedRunId(null)
  }, [acceptedRunId, path])

  function openAcceptedRun(id: string) {
    setAcceptedRunId(id)
    move(`/runs/${encodeURIComponent(id)}`)
  }

  function logout() {
    if (!requestNavigation('/login', () => void finishLogout())) return
    void finishLogout()
  }

  async function finishLogout() {
    setSigningOut(true)
    setError('')
    try {
      await signOut()
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : 'Could not sign out.')
    } finally {
      setSigningOut(false)
    }
  }

  const navigation = (compact: boolean) => <WorkspaceNavigation session={session} focused={focused} compact={compact}
    collapsed={!focused && collapsed} toggle={() => setCollapsed(value => !value)}
    research={research} signingOut={signingOut} logout={logout} updateProfile={updateProfile} />

  return <WorkflowLibraryProvider key={session.user.id} ownerId={session.user.id} managementEnabled={session.capabilities.workflowManagement}>
    <div className={focused ? 'workspace workspace--focused' : collapsed ? 'workspace workspace--collapsed' : 'workspace'}>
    <a className="skip" href="#main-content">Skip to content</a>
    {!integratedMenu && navigation(false)}
    <div className="workspace-main">
      {isLocalMock && !integratedMenu && <div className="workspace-demo-indicator"><ModeBadge /></div>}
      {error && <Feedback className="session-error error" kind="alert">{error}</Feedback>}
      <main id="main-content" tabIndex={-1} key={path}>
        <FocusedWorkspaceContext.Provider value={integratedMenu ? navigation(true) : null}>
          <WorkspaceRouteView route={route} session={session} acceptedRunId={acceptedRunId} openAcceptedRun={openAcceptedRun} />
        </FocusedWorkspaceContext.Provider>
      </main>
    </div>
  </div>
  </WorkflowLibraryProvider>
}
