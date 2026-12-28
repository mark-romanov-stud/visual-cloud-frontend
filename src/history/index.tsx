import { Feedback, PageHeader, Panel, StructuralSkeleton, EmptyState } from '../shared/ui';
import { useEffect, useState, type MouseEvent } from 'react'
import Button from '@mui/material/Button'
import scenarios from '../../fixtures/ui-scenarios.json'
import type { DraftHistoryPage, DraftResultAvailability } from '../contracts/proposed'
import { runPriorities, type RunStatus as RunStatusValue } from '../contracts/runs'
import { dateLabel, readablePriority, RunStatus, statusName } from '../runs/presentation'
import './history.css'

type HistoryFixtureItem = Omit<DraftHistoryPage['items'][number],
  'status' | 'priority' | 'selected_environments' | 'result_availability'> & {
  // JSON imports widen literal strings. Keep the fixture distinct from a decoded API response.
  status: string
  priority: string
  selected_environments: string[]
  result_availability: string
}

const fixture = scenarios.scenarios.find(scenario => scenario.id === 'history-list')?.response
const fixtureOwner = scenarios.scenarios.find(scenario => scenario.id === 'session-active')?.response?.user?.id
const historyStatuses = ['SUCCEEDED', 'FAILED'] satisfies RunStatusValue[]
const resultLabels: Partial<Record<DraftResultAvailability, string>> = {
  AVAILABLE: 'Available',
  UNAVAILABLE: 'Unavailable',
}


function historyRow(item: HistoryFixtureItem) {
  return {
    id: item.run_id,
    path: '/runs/' + encodeURIComponent(item.run_id),
    shortId: item.run_id.length > 12 ? item.run_id.slice(0, 8) + '…' + item.run_id.slice(-4) : item.run_id,
    status: item.status,
    version: 'v' + item.workflow_version.version,
    versionId: item.workflow_version.id,
    accepted: dateLabel(item.accepted_at),
    finished: dateLabel(item.finished_at),
    priority: readablePriority(item.priority),
    result: item.result_availability === 'AVAILABLE' || item.result_availability === 'UNAVAILABLE'
      ? resultLabels[item.result_availability] : item.result_availability,
  }
}

export default function History({ userId, navigate }: {
  userId: string
  navigate: (path: string) => void
}) {
  const [scenario] = useState(() => new URLSearchParams(location.search).get('historyScenario'))
  const [attempt, setAttempt] = useState(0)
  const [phase, setPhase] = useState<'loading' | 'error' | 'ready'>('loading')
  const [status, setStatus] = useState('')
  const [priority, setPriority] = useState('')
  const [page, setPage] = useState(0)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPhase(scenario === 'error' && attempt === 0 ? 'error' : 'ready')
    }, 350)
    return () => window.clearTimeout(timer)
  }, [attempt, scenario])

  const items: HistoryFixtureItem[] = userId === fixtureOwner && scenario !== 'empty' ? fixture?.items ?? [] : []
  const filtered = items.filter(item => (!status || item.status === status) && (!priority || item.priority === priority))
  // The supplied response is a single page. Split the same demo rows only for the pagination scenario.
  const pageSize = scenario === 'paged' ? 1 : Math.max(1, items.length)
  const visible = filtered.slice(page * pageSize, (page + 1) * pageSize).map(historyRow)
  const canAdvance = (page + 1) * pageSize < filtered.length

  function openRun(event: MouseEvent<HTMLAnchorElement>, path: string) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    navigate(path)
  }

  return <section className="page history-page">
    <PageHeader>
      <h1>Run history</h1>
      <span className="muted">Demo runs</span>
    </PageHeader>

    {phase === 'loading' && <StructuralSkeleton label="Loading run history…" variant="list" rows={4} />}
    {phase === 'error' && <Panel className="history-controls">
      <Feedback kind="alert" className="error">Could not load run history.</Feedback>
      <Button variant="outlined" size="small" onClick={() => {
        setPhase('loading')
        setAttempt(attempt + 1)
      }}>Retry</Button>
    </Panel>}
    {phase === 'ready' && <>
      <Panel className="toolbar history-controls" role="group" aria-label="Run filters">
        <label>Status
          <select value={status} onChange={event => {
            setStatus(event.currentTarget.value)
            setPage(0)
          }}>
            <option value="">All statuses</option>
            {historyStatuses.map(value => <option key={value} value={value}>{statusName(value)}</option>)}
          </select>
        </label>
        <label>Priority
          <select value={priority} onChange={event => {
            setPriority(event.currentTarget.value)
            setPage(0)
          }}>
            <option value="">All priorities</option>
            {runPriorities.map(value =>
              <option key={value} value={value}>{readablePriority(value)}</option>)}
          </select>
        </label>
      </Panel>
      {visible.length ? <Panel className="run-table-wrap">
        <ul className="history-cards" aria-label="Run history">
          {visible.map(row => <li className="history-card" key={row.id}>
            <div className="history-card-top">
              <a href={row.path} aria-label={'Open run ' + row.id} title={row.id} onClick={event => openRun(event, row.path)}>{row.shortId}</a>
              <RunStatus value={row.status} />
            </div>
            <dl className="history-card-fields">
              <div><dt>Version</dt><dd>{row.version}</dd></div>
              <div><dt>Priority</dt><dd>{row.priority}</dd></div>
              <div><dt>Accepted</dt><dd>{row.accepted}</dd></div>
              <div><dt>Finished</dt><dd>{row.finished}</dd></div>
              <div><dt>Result</dt><dd>{row.result}</dd></div>
            </dl>
          </li>)}
        </ul>
        <table className="run-table" aria-label="Run history">
          <thead><tr>
            <th scope="col">Run</th><th scope="col">Status</th><th scope="col">Version</th>
            <th scope="col">Accepted</th><th scope="col">Finished</th>
            <th scope="col">Priority</th><th scope="col">Result</th>
          </tr></thead>
          <tbody>{visible.map(row => <tr key={row.id}>
            <th scope="row"><a href={row.path} onClick={event => openRun(event, row.path)}>{row.id}</a></th>
            <td><RunStatus value={row.status} /></td>
            <td title={row.versionId}>{row.version}</td>
            <td>{row.accepted}</td><td>{row.finished}</td>
            <td>{row.priority}</td><td>{row.result}</td>
          </tr>)}</tbody>
        </table>
      </Panel> : <EmptyState title={items.length ? 'No runs match these filters.' : 'No runs yet.'} />}
      {(page > 0 || canAdvance) && <nav className="toolbar" aria-label="History pages">
        <Button size="small" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous page</Button>
        <Feedback kind="status" as="span">Page {page + 1}</Feedback>
        <Button size="small" disabled={!canAdvance} onClick={() => setPage(page + 1)}>Next page</Button>
      </nav>}
    </>}
  </section>
}
