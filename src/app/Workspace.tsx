import { useEffect, useState } from 'react'
import { ApiError, isMock } from '../api'
import type { Session } from '../auth/session'
import type { ProfileUpdater } from '../profile/api'
import { Feedback, ModeBadge } from '../shared/ui'
import { WorkspaceNavigation } from './WorkspaceNavigation'
import { WorkflowLibraryProvider } from '../workflows/WorkflowLibraryProvider'
import { ThemeToggle } from '../shared/ui/ThemeToggle'
import { move, requestNavigation } from './location'
import { resolveWorkspaceRoute, WorkspaceRouteView } from './routes'

export function Workspace({ session, path, signOut, updateProfile }: {
  session: Session; path: string; signOut: () => Promise<void>; updateProfile: ProfileUpdater
}) {
  const [collapsed, setCollapsed] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [error, setError] = useState('')
  const [acceptedRunId, setAcceptedRunId] = useState<string | null>(null)
  const route = resolveWorkspaceRoute(path)
  const research = route.kind === 'research'
  const historyView = route.kind === 'history'
  const focused = route.kind === 'editor' || route.kind === 'launch'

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

  return <WorkflowLibraryProvider key={session.user.id} ownerId={session.user.id} managementEnabled={session.capabilities.workflowManagement}>
    <div className={focused ? 'workspace workspace--focused' : collapsed ? 'workspace workspace--collapsed' : 'workspace'}>
    <a className="skip" href="#main-content">Skip to content</a>
    <WorkspaceNavigation session={session} focused={focused} collapsed={!focused && collapsed} toggle={() => setCollapsed(value => !value)}
      research={research} history={historyView} signingOut={signingOut} logout={logout} updateProfile={updateProfile} />
    <div className="workspace-main">
      {!focused && <header className="topbar"><span>Workspace</span>
        <div className="topbar-actions">{isMock && <ModeBadge />}<ThemeToggle /></div></header>}
      {error && <Feedback className="session-error error" kind="alert">{error}</Feedback>}
      <main id="main-content" tabIndex={-1} key={path}>
        <WorkspaceRouteView route={route} session={session} acceptedRunId={acceptedRunId} openAcceptedRun={openAcceptedRun} />
      </main>
    </div>
  </div>
  </WorkflowLibraryProvider>
}
