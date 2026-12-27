import { useEffect, useState } from 'react'
import { LogOut, List, ChartNoAxesColumnIncreasing, History as HistoryIcon } from 'lucide-react'
import { ApiError, isMock } from '../api'
import type { Session } from '../auth/session'
import { Brand, Feedback, ModeBadge } from '../shared/ui'
import { Link } from './Link'
import { ThemeToggle } from '../shared/ui/ThemeToggle'
import { move, requestNavigation } from './location'
import { resolveWorkspaceRoute, routeAvailability, WorkspaceRouteView } from './routes'

export function Workspace({ session, path, signOut }: {
  session: Session; path: string; signOut: () => Promise<void>
}) {
  const [signingOut, setSigningOut] = useState(false)
  const [error, setError] = useState('')
  const [acceptedRunId, setAcceptedRunId] = useState<string | null>(null)
  const route = resolveWorkspaceRoute(path)
  const research = route.kind === 'research'
  const historyView = route.kind === 'history'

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

  return <div className="workspace">
    <a className="skip" href="#main-content">Skip to content</a>
    <aside className="sidebar">
      <Brand />
      <nav aria-label="Workspace">
        <Link to="/workflows" current={!research && !historyView}><List size={16} aria-hidden="true" />My workflows</Link>
        {routeAvailability.history && <Link to="/history" current={historyView}>
          <HistoryIcon size={16} aria-hidden="true" />History
        </Link>}
        {routeAvailability.research && <Link to="/research" current={research}>
          <ChartNoAxesColumnIncreasing size={16} aria-hidden="true" />Research
        </Link>}
      </nav>
      <div className="account">
        <span className="avatar" aria-hidden="true">{session.user.username.slice(0, 1).toUpperCase()}</span>
        <span title={session.user.email}>{session.user.username}</span>
        <button type="button" aria-label="Sign out" title="Sign out" disabled={signingOut}
          onClick={logout}><LogOut size={15} aria-hidden="true" /></button>
      </div>
    </aside>
    <div className="workspace-main">
      <header className="topbar"><span>Workspace</span>
        <div className="topbar-actions">{isMock && <ModeBadge />}<ThemeToggle /></div></header>
      {error && <Feedback className="session-error error" kind="alert">{error}</Feedback>}
      <main id="main-content" tabIndex={-1} key={path}>
        <WorkspaceRouteView route={route} session={session} acceptedRunId={acceptedRunId} openAcceptedRun={openAcceptedRun} />
      </main>
    </div>
  </div>
}
