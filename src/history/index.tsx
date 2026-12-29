import { useEffect, useState, type MouseEvent, type FormEvent } from 'react'
import Button from '@mui/material/Button'
import { ArrowLeft } from 'lucide-react'
import { ApiError, isLocalMock } from '../api'
import { Feedback, PageHeader, Panel, StructuralSkeleton } from '../shared/ui'
import { FieldSelect } from '../shared/ui/FieldSelect'
import type { RunHistoryPage, RunHistoryItem } from '../contracts/run-history'
import { runStatuses } from '../contracts/runs'
import { dateLabel, readableEnvironment, readablePriority, RunStatus, statusName } from '../runs/presentation'
import { getWorkflow, type Workflow } from '../workflows/api'
import { listWorkflowRuns } from './api'
import { filterHistoryPage, historyQueryError, historySearch, readHistoryQuery, workflowHistoryPath, type HistoryQuery } from './model'
import { historySessionGeneration } from './paging-state'
import './history.css'

const filterKey = (query: HistoryQuery) => historySearch({ ...query, cursor: '' })
const shortId = (id: string) => id.length > 12 ? id.slice(0, 8) + '…' + id.slice(-4) : id
function initialPaging(userId: string, workflowId: string, sessionGeneration: string) {
  const saved = history.state?.historyPaging
  const query = readHistoryQuery(location.search)
  // Cursors originate from an owner-scoped API and must not cross sessions,
  // even when a session-sync remount retains the same browser history entry.
  const sameScope = saved?.ownerId === userId && saved?.workflowId === workflowId && saved?.sessionGeneration === sessionGeneration
  if (saved && !sameScope) query.cursor = ''
  const samePage = sameScope && saved.filterKey === filterKey(query)
  const trail: string[] = samePage && Array.isArray(saved.trail) &&
    saved.trail.every((item: unknown) => typeof item === 'string') ? saved.trail : []
  const focusRunId = samePage && typeof saved.focusRunId === 'string' ? saved.focusRunId : undefined
  return { query, trail, focusRunId }
}
type HistoryItem = RunHistoryItem

function Time({ value }: { value: string | null }) {
  return value ? <time dateTime={value}>{dateLabel(value)}</time> : <>No data</>
}
function Environments({ item }: { item: HistoryItem }) {
  const selected=[...new Set(item.steps.flatMap(step=>step.selected_environment?[step.selected_environment]:[]))]
  return <>{selected.length ? selected.map(readableEnvironment).join(', ') : 'No data'}</>
}

export default function History({ userId, workflowId, navigate }: {
  userId: string; workflowId: string
  navigate: (path: string, replace?: boolean, state?: unknown) => void
}) {
  const [sessionGeneration] = useState(historySessionGeneration)
  const [initial] = useState(() => initialPaging(userId, workflowId, sessionGeneration))
  const [query, setQuery] = useState(initial.query)
  const [fields, setFields] = useState(initial.query)
  const [trail, setTrail] = useState(initial.trail)
  const [attempt, setAttempt] = useState(0)
  const [read, setRead] = useState<{ phase: 'loading' | 'error' | 'retry' | 'ready' | 'unavailable'; workflow?: Workflow; page?: RunHistoryPage; cursor?: string }>({ phase: 'loading' })
  const [message, setMessage] = useState('')
  const invalidQuery = historyQueryError(query)
  const invalidFields = historyQueryError(fields)

  useEffect(() => {
    // Stamp even a direct-link cursor before requesting data so a subsequent
    // account switch can identify and discard that cursor. Keep valid filters.
    history.replaceState({ ...history.state, historyPaging: {
      ownerId: userId, workflowId, sessionGeneration, filterKey: filterKey(initial.query),
      trail: initial.trail, focusRunId: initial.focusRunId,
    } }, '', workflowHistoryPath(workflowId) + historySearch(initial.query))
  }, [initial, userId, workflowId, sessionGeneration])

  useEffect(() => {
    const controller = new AbortController()
    setRead(previous => invalidQuery ? { phase: 'loading' } : {...previous, phase: 'loading'})
    if (invalidQuery) return () => controller.abort()
    void Promise.all([getWorkflow(workflowId, controller.signal), listWorkflowRuns(workflowId, query.cursor, controller.signal)])
      .then(([workflow, page]) => {
        if (controller.signal.aborted) return
        if (workflow.id !== workflowId || (page.next_cursor !== null &&
          (page.items.length === 0 || page.next_cursor === query.cursor || trail.includes(page.next_cursor)))) {
          throw Error('Invalid history page.')
        }
        setRead({ phase: 'ready', workflow, page, cursor: query.cursor })
      }).catch(failure => {
        if (controller.signal.aborted) return
        if (failure instanceof ApiError && failure.status === 503) {
          setRead(previous => ({ ...previous, phase: 'retry' }))
        } else {
          setRead({ phase: failure instanceof ApiError && (failure.status === 404 || failure.status === 403) ? 'unavailable' : 'error' })
        }
      })
    return () => controller.abort()
  }, [workflowId, userId, query.cursor, attempt, invalidQuery, trail])

  useEffect(() => {
    const saved = history.state?.historyPaging
    if (read.phase !== 'ready' || saved?.ownerId !== userId || saved?.workflowId !== workflowId || saved?.sessionGeneration !== sessionGeneration || typeof saved.focusRunId !== 'string') return
    const id = saved.focusRunId
    const timer = window.requestAnimationFrame(() => {
      const links = document.querySelectorAll<HTMLAnchorElement>('.history-results a')
      const target = Array.from(links).find(link => link.getAttribute('href') === '/runs/' + encodeURIComponent(id) && link.getClientRects().length > 0)
      target?.focus({ preventScroll: true })
      history.replaceState({ ...history.state, historyPaging: { ...saved, focusRunId: undefined } }, '')
    })
    return () => window.cancelAnimationFrame(timer)
  }, [read.phase, userId, workflowId, sessionGeneration])

  function updateQuery(next: HistoryQuery, nextTrail: string[]) {
    history.replaceState({ ...history.state, historyPaging: { ownerId: userId, workflowId, sessionGeneration, filterKey: filterKey(next), trail: nextTrail } }, '', workflowHistoryPath(workflowId) + historySearch(next))
    setTrail(nextTrail)
    setQuery(next)
    setFields(next)
    setMessage('')
  }
  function apply(event: FormEvent) {
    event.preventDefault()
    if (invalidFields) { setMessage(invalidFields); return }
    updateQuery({ ...fields, cursor: query.cursor }, trail)
  }
  function openRun(event: MouseEvent<HTMLAnchorElement>, item: HistoryItem) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    // A failed next-page request may still show the last confirmed page.
    // Return to the displayed cursor, not the failed request's cursor.
    const displayedCursor = read.cursor ?? query.cursor
    const displayedQuery = {...query, cursor: displayedCursor}
    const displayedTrail = displayedCursor === query.cursor ? trail : trail.at(-1) === displayedCursor ? trail.slice(0,-1) : []
    const returnTo = workflowHistoryPath(workflowId) + historySearch(displayedQuery)
    history.replaceState({ ...history.state, historyPaging: { ownerId: userId, workflowId, sessionGeneration, filterKey: filterKey(displayedQuery), trail:displayedTrail, focusRunId: item.run_id } }, '', returnTo)
    navigate('/runs/' + encodeURIComponent(item.run_id), false, { workflowHistory: {
      ownerId: userId, workflowId, sessionGeneration, runId: item.run_id, returnTo,
      index: history.state?.vcpNavigationIndex ?? 0,
    } })
  }
  function RunLink({ item }: { item: HistoryItem }) {
    return <a href={'/runs/' + encodeURIComponent(item.run_id)} aria-label={'Open run ' + item.run_id} title={item.run_id}
      onClick={event => openRun(event, item)}>{shortId(item.run_id)}</a>
  }
  const loaded = read.page?.items ?? []
  const retained = read.phase !== 'ready' && Boolean(read.page)
  const failureLabel = (item: HistoryItem) => item.failure ? [item.failure.operation, item.failure.category, item.failure.safe_message].filter(Boolean).join(' · ') : ''
  const rows = filterHistoryPage(loaded,query)
  const filtered = Boolean(query.status || query.from || query.to)

  return <section className="page history-page">
    <div><Button size="small" className="history-back" startIcon={<ArrowLeft size={17} aria-hidden="true" />} onClick={() => navigate('/workflows')}>Workflows</Button></div>
    <PageHeader className="history-heading"><div><h1>Run history</h1>
      {read.workflow && <p className="history-workflow">{read.workflow.name}{read.workflow.archived_at !== null && <span className="muted"> · Archived</span>}</p>}
    </div></PageHeader>
    {isLocalMock && <p className="muted history-preview">Local mock · Executed runs on this computer</p>}

    {read.phase !== 'unavailable' && <form className="history-controls" aria-label="Run filters" onSubmit={apply}>
      <p className="muted history-filter-scope">Filters apply to this page only. Use Next page to browse more runs.</p>
      <div className="history-status-field"><span id="history-status-label">Status</span><FieldSelect label="Status" value={fields.status}
        options={[{ value: '', label: 'All statuses' }, ...runStatuses.map(value => ({ value, label: statusName(value) }))]}
        onChange={status => setFields(current => ({ ...current, status }))} /></div>
      <label>From (UTC)<input type="date" value={fields.from} aria-invalid={Boolean(invalidFields)} onChange={event => setFields(current => ({ ...current, from: event.target.value }))} /></label>
      <label>To (UTC)<input type="date" value={fields.to} aria-invalid={Boolean(invalidFields)} onChange={event => setFields(current => ({ ...current, to: event.target.value }))} /></label>
      <Button type="submit" size="small" variant="outlined">Apply filters</Button>
      {(filtered || invalidQuery || fields.status || fields.from || fields.to) && <Button size="small" onClick={() => updateQuery({ status: '', from: '', to: '', cursor: invalidQuery ? '' : query.cursor }, invalidQuery ? [] : trail)}>Clear filters</Button>}
    </form>}
    {(message || invalidQuery) && <Feedback kind="alert" className="error">{message || invalidQuery}</Feedback>}
    {invalidQuery && query.cursor && <Button size="small" onClick={() => updateQuery({ ...query, cursor: '' }, [])}>Back to first page</Button>}
    {!invalidQuery && read.phase === 'loading' && <StructuralSkeleton label="Loading run history…" variant="list" rows={4} />}
    {read.phase === 'unavailable' && <Panel className="history-state"><h2>Workflow unavailable</h2><p className="muted">This workflow could not be opened.</p></Panel>}
    {(read.phase === 'error' || read.phase === 'retry') && <Panel className="history-state"><Feedback kind="alert">Could not load run history.{retained ? ' Showing the last confirmed page.' : ''}</Feedback>
      <Button variant="outlined" size="small" onClick={() => setAttempt(value => value + 1)}>Retry</Button>
      {query.cursor && <Button size="small" onClick={() => updateQuery({ ...query, cursor: '' }, [])}>Back to first page</Button>}
    </Panel>}
    {(read.phase === 'ready' || retained) && <>
      <div className="history-page-tools"><Button size="small" variant="outlined" disabled={retained} onClick={() => query.cursor ? updateQuery({...query,cursor:''},[]) : setAttempt(value=>value+1)}>Refresh history</Button></div>
      {rows.length ? <Panel className="history-results">
        <ul className="history-cards" aria-label="Run history">{rows.map(item => <li className="history-card" key={item.run_id}>
          <div className="history-card-top"><RunLink item={item} /><RunStatus value={item.status} /></div>
          <dl className="history-card-fields">
            <div><dt>Version</dt><dd title={item.workflow_version_id}>v{item.workflow_version}</dd></div>
            <div><dt>Priority</dt><dd>{readablePriority(item.priority)}</dd></div>
            <div><dt>Accepted</dt><dd><Time value={item.accepted_at} /></dd></div>
            <div><dt>Started</dt><dd><Time value={item.started_at} /></dd></div>
            <div><dt>Finished</dt><dd><Time value={item.finished_at} /></dd></div>
            <div><dt>Selected environments</dt><dd><Environments item={item} /></dd></div>
            <div><dt>Steps</dt><dd>{item.steps.length} steps</dd></div>
            {item.failure && <div className="history-failure"><dt>Failure</dt><dd>{failureLabel(item)}</dd></div>}
          </dl>
        </li>)}</ul>
        <table className="history-table" aria-label="Run history"><thead><tr>
          <th scope="col">Run</th><th scope="col">Status</th><th scope="col">Version</th><th scope="col">Accepted / started / finished</th><th scope="col">Priority / selected environments</th><th scope="col">Steps / failure</th>
        </tr></thead><tbody>{rows.map(item => <tr key={item.run_id}>
          <th scope="row"><RunLink item={item} /></th><td><RunStatus value={item.status} /></td><td title={item.workflow_version_id}>v{item.workflow_version}</td>
          <td><Time value={item.accepted_at} /><span className="history-secondary"><Time value={item.started_at} /></span><span className="history-secondary"><Time value={item.finished_at} /></span></td>
          <td>{readablePriority(item.priority)}<span className="history-secondary"><Environments item={item} /></span></td><td>{item.steps.length} steps{item.failure && <span className="history-secondary history-failure">{failureLabel(item)}</span>}</td>
        </tr>)}</tbody></table>
      </Panel> : <Panel className="history-state"><Feedback kind="status">{filtered ? 'No runs match these filters on this page.' : query.cursor ? 'No runs on this page.' : 'No runs yet.'}</Feedback></Panel>}
      {!retained && (query.cursor || read.page?.next_cursor) && <nav className="history-pagination" aria-label="History pages">
        {trail.length > 0 ? <Button size="small" variant="outlined" onClick={() => updateQuery({ ...query, cursor: trail.at(-1) ?? '' }, trail.slice(0, -1))}>Previous page</Button>
          : query.cursor && <Button size="small" onClick={() => updateQuery({ ...query, cursor: '' }, [])}>Back to first page</Button>}
        <Feedback kind="status" as="span">{filtered ? `${rows.length} of ${loaded.length} runs on this page` : `${loaded.length} ${loaded.length === 1 ? 'run' : 'runs'} on this page`}</Feedback>
        <Button size="small" variant="outlined" disabled={!read.page?.next_cursor} onClick={() => read.page?.next_cursor && updateQuery({ ...query, cursor: read.page.next_cursor }, [...trail, query.cursor])}>Next page</Button>
      </nav>}
    </>}
  </section>
}
