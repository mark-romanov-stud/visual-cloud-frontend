import { lazy, Suspense } from 'react'
import { isMock } from '../api'
import { historyAvailable } from '../history/availability'
import { readHistoryReturn } from '../history/model'
import { historySessionGeneration } from '../history/paging-state'
import type { Session } from '../auth/session'
import type { WorkflowSection } from '../contracts/workflows'
import { readDraftSeed } from '../workflows/draft-seed'
import { Brand, StructuralSkeleton } from '../shared/ui'
import { Link } from './Link'
import { move } from './location'

const WorkflowList = lazy(() => import('../workflows/WorkflowList').then(module => ({ default: module.WorkflowList })))
const Launch = lazy(() => import('../launch').then(module => ({ default: module.Launch })))
const WorkflowEditor = lazy(() => import('../workflows/WorkflowEditor').then(module => ({ default: module.WorkflowEditor })))
const RunView = lazy(() => import('../runs').then(module => ({ default: module.RunView })))
const Research = isMock ? (import.meta.env.DEV ? lazy(() => import('../research')) : null) : lazy(() => import('../research/observed'))
const History = lazy(() => import('../history'))
const Registration = import.meta.env.DEV && isMock ? lazy(() => import('../registration')) : null

/** Route availability is explicit; synthetic previews stay limited to development mock mode. */
export const routeAvailability = {
  research: Research !== null,
  registration: Registration !== null,
}

export type WorkspaceRoute = { kind: 'workflows'; section: WorkflowSection }
  | { kind: 'editor'; workflowId?: string }
  | { kind: 'launch'; workflowId: string; versionId: string }
  | { kind: 'run'; runId: string }
  | { kind: 'history'; workflowId: string }
  | { kind: 'research' }
  | { kind: 'unavailable' }

export function resolveWorkspaceRoute(path: string, historyEnabled = false): WorkspaceRoute {
  if (path === '/' || path === '/workflows') return { kind: 'workflows', section: 'active' }
  if (path === '/workflows/pinned') return { kind: 'workflows', section: 'pinned' }
  if (path === '/workflows/archive') return { kind: 'workflows', section: 'archive' }
  const edit = path.match(/^\/workflows\/([a-zA-Z0-9-]+)\/edit$/)
  if (path === '/workflows/new' || edit) return { kind: 'editor', workflowId: edit?.[1] }
  const launch = path.match(/^\/workflows\/([a-zA-Z0-9-]+)\/versions\/([a-zA-Z0-9-]+)\/launch$/)
  if (launch) return { kind: 'launch', workflowId: launch[1], versionId: launch[2] }
  const run = path.match(/^\/runs\/([a-zA-Z0-9-]+)$/)
  if (run) return { kind: 'run', runId: run[1] }
  const workflowHistory = path.match(/^\/workflows\/([a-zA-Z0-9-]+)\/history$/)
  if (historyEnabled && workflowHistory) return { kind: 'history', workflowId: workflowHistory[1] }
  if (routeAvailability.research && path === '/research') return { kind: 'research' }
  return { kind: 'unavailable' }
}

export function validReturnPath(path: string) {
  return /^\/workflows(?:\/|$)|^\/runs\//.test(path)
    || (routeAvailability.research && path === '/research')
}

export function WorkspaceRouteView({ route, session, acceptedRunId, openAcceptedRun }: {
  route: WorkspaceRoute
  session: Session
  acceptedRunId: string | null
  openAcceptedRun: (id: string) => void
}) {
  switch (route.kind) {
    case 'workflows':
      return <Suspense fallback={<div className="page"><StructuralSkeleton label="Loading workflows…" variant="cards" rows={6} /></div>}>
        <WorkflowList section={route.section} navigate={move} userId={session.user.id} capabilities={session.capabilities} createDraft={seed => move('/workflows/new', false, { workflowDraft: { ...seed, ownerId: session.user.id } })} />
      </Suspense>
    case 'editor':
      return <Suspense fallback={<div className="page"><StructuralSkeleton label="Loading editor…" variant="graph" rows={4} /></div>}>
        <WorkflowEditor key={session.user.id} ownerId={session.user.id} workflowId={route.workflowId} initialDraft={route.workflowId ? undefined : readDraftSeed(history.state?.workflowDraft, session.user.id)} navigate={move} capabilities={session.capabilities} />
      </Suspense>
    case 'launch':
      return <Suspense fallback={<div className="page"><StructuralSkeleton label="Loading launch…" rows={3} /></div>}>
        <Launch ownerId={session.user.id} workflowId={route.workflowId} versionId={route.versionId} navigate={move} openAcceptedRun={openAcceptedRun} capabilities={session.capabilities} />
      </Suspense>
    case 'run': {
      const historyReturn = historyAvailable(session.capabilities) ? readHistoryReturn(history.state?.workflowHistory, session.user.id, route.runId, historySessionGeneration()) : null
      return <Suspense fallback={<div className="page"><StructuralSkeleton label="Loading run…" variant="graph" rows={4} /></div>}>
        <RunView runId={route.runId} navigate={move} replayFromStart={route.runId === acceptedRunId}
          historyBack={historyReturn ? () => {
            if (history.state?.vcpNavigationIndex === historyReturn.index + 1) history.back()
            else move(historyReturn.returnTo)
          } : undefined} />
      </Suspense>
    }
    case 'history':
      if (historyAvailable(session.capabilities)) return <Suspense fallback={<div className="page"><StructuralSkeleton label="Loading run history…" variant="list" /></div>}>
        <History key={session.user.id + ':' + route.workflowId} userId={session.user.id} workflowId={route.workflowId} navigate={move} />
      </Suspense>
      break
    case 'research':
      if (Research) return <Suspense fallback={<div className="page"><StructuralSkeleton label="Loading research…" variant="list" /></div>}>
        <Research />
      </Suspense>
      break
  }
  return <section className="page"><h1>Resource unavailable</h1>
    <p className="muted">This item could not be opened.</p><Link to="/workflows">Back to my workflows</Link></section>
}

export function DemoRegistrationRoute() {
  if (!Registration) return null
  return <Suspense fallback={<div className="page"><StructuralSkeleton label="Loading registration demo…" /></div>}>
    <Registration brand={<Brand iconOnly />} signIn={<Link to="/login">Back to sign in</Link>} />
  </Suspense>
}
