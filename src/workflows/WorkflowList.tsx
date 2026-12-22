import { Button } from '@mui/material'
import { useEffect, useRef, useState } from 'react'
import { pickCsvAndOpenLaunch } from '../launch/file-picker'
import { launchPath, listWorkflows, type Workflow } from './api'
import './workflows.css'

interface Props {
  navigate: (path: string) => void
}

const displayDate = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})

function createdDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.valueOf()) ? '—' : displayDate.format(date)
}

export function WorkflowList({ navigate }: Props) {
  const [items, setItems] = useState<Workflow[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(true)
  const [initialLoad, setInitialLoad] = useState(0)
  const moreRequest = useRef<AbortController | null>(null)

  useEffect(() => {
    const request = new AbortController()
    setLoading(true)
    setError(false)
    listWorkflows(null, request.signal)
      .then((page) => {
        if (request.signal.aborted) return
        setItems(page.items)
        setCursor(page.next_cursor)
      })
      .catch(() => {
        if (!request.signal.aborted) setError(true)
      })
      .finally(() => {
        if (!request.signal.aborted) setLoading(false)
      })
    return () => {
      request.abort()
      moreRequest.current?.abort()
    }
  }, [initialLoad])

  async function loadMore() {
    if (moreRequest.current || cursor === null) return
    const request = new AbortController()
    moreRequest.current = request
    setError(false)
    setLoading(true)
    try {
      const page = await listWorkflows(cursor, request.signal)
      if (request.signal.aborted) return
      setItems((previous) => {
        const seen = new Set(previous.map((workflow) => workflow.id))
        return [...previous, ...page.items.filter((workflow) => !seen.has(workflow.id))]
      })
      setCursor(page.next_cursor)
    } catch {
      if (!request.signal.aborted) setError(true)
    } finally {
      if (moreRequest.current === request) moreRequest.current = null
      if (!request.signal.aborted) setLoading(false)
    }
  }

  const create = () => navigate('/workflows/new')

  return (
    <section className="page wf-page">
      <header className="page-header wf-heading">
        <h1>My workflows</h1>
        <Button size="small" variant="contained" onClick={create}>Create workflow</Button>
      </header>

      {items.length > 0 && (
        <div className="panel wf-table-wrap">
          <table className="wf-table" aria-label="Saved workflows">
            <thead>
              <tr><th scope="col">Name</th><th scope="col">Version</th><th scope="col">Created</th><th scope="col"><span className="wf-sr">Actions</span></th></tr>
            </thead>
            <tbody>
              {items.map((workflow) => {
                const version = workflow.latest_version
                return (
                  <tr key={workflow.id}>
                    <th scope="row">
                      {workflow.name}
                      {workflow.archived_at && <small className="muted">Archived</small>}
                    </th>
                    <td>{version ? `v${version.version}` : '—'}</td>
                    <td><time dateTime={workflow.created_at}>{createdDate(workflow.created_at)}</time></td>
                    <td>
                      <div className="wf-row-actions">
                        <Button
                          size="small"
                          variant="text"
                          onClick={() => navigate(`/workflows/${encodeURIComponent(workflow.id)}/edit`)}
                          aria-label={`Edit ${workflow.name}`}
                        >Edit</Button>
                        {version && (
                          <Button
                            size="small"
                            variant="text"
                            onClick={() => pickCsvAndOpenLaunch(workflow.id, version.id, navigate)}
                            aria-label={`Run ${workflow.name} with new file`}
                          >Run with new file…</Button>
                        )}
                        <Button
                          size="small"
                          variant="outlined"
                          disabled={!version}
                          onClick={() => version && navigate(launchPath(workflow.id, version.id))}
                          aria-label={`Open ${workflow.name}`}
                        >Open</Button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {loading && <div className="panel wf-state" role="status">Loading your saved workflows…</div>}

      {error && (
        <div className="panel wf-state" role="alert">
          <strong>Workflows could not be loaded</strong>
          <p className="muted">Check your connection and try again.</p>
          <Button
            size="small"
            variant="outlined"
            onClick={() => items.length > 0 ? void loadMore() : setInitialLoad((value) => value + 1)}
          >Try again</Button>
        </div>
      )}

      {!loading && !error && items.length === 0 && (
        <div className="panel wf-state">
          <strong>No workflows yet</strong>
          <p className="muted">Create a workflow to start processing CSV files.</p>
          <Button size="small" variant="contained" onClick={create}>Create workflow</Button>
        </div>
      )}

      {!loading && !error && cursor !== null && (
        <Button size="small" variant="outlined" onClick={() => void loadMore()}>Load more</Button>
      )}
    </section>
  )
}
