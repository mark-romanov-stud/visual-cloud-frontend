import { Feedback, PageHeader, Panel } from '../shared/ui';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { isMock } from '../api'
import type { InputCapabilities } from '../contracts/capabilities'
import { pickFileAndOpenLaunch } from '../launch/file-picker'
import { launchPath, listWorkflows, updateMockWorkflow, type Workflow } from './api'
import './workflows.css'

interface Props {
  navigate: (path: string) => void
  capabilities: InputCapabilities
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

export function WorkflowList({ navigate, capabilities }: Props) {
  const [items, setItems] = useState<Workflow[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(true)
  const [initialLoad, setInitialLoad] = useState(0)
  const moreRequest = useRef<AbortController | null>(null)
  const searchField = useRef<HTMLInputElement | null>(null)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('newest')
  const [action, setAction] = useState<{ kind: 'rename' | 'archive'; workflow: Workflow } | null>(null)
  const [name, setName] = useState('')
  const [actionError, setActionError] = useState('')
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const focusSearchOnClose = useRef(false)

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
  const visibleItems = isMock ? items.filter((workflow) =>
    workflow.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  ) : items
  if (isMock && sort === 'name') visibleItems.sort((a, b) => a.name.localeCompare(b.name))

  function openAction(kind: 'rename' | 'archive', workflow: Workflow) {
    setName(workflow.name)
    setActionError('')
    setNotice('')
    setAction({ kind, workflow })
  }

  async function submitAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!action || pending) return
    const renaming = action.kind === 'rename'
    if (renaming && !name.trim()) {
      setActionError('Enter a workflow name.')
      return
    }

    setPending(true)
    setActionError('')
    try {
      const updated = await updateMockWorkflow(action.workflow.id, action.kind, renaming ? { name: name.trim() } : {})
      setItems((previous) => previous.flatMap((workflow) =>
        workflow.id === updated.id ? (updated.archived_at ? [] : [updated]) : [workflow],
      ))
      focusSearchOnClose.current = Boolean(updated.archived_at) ||
        !updated.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
      setNotice(renaming ? `Renamed to ${updated.name}.` : `Archived ${updated.name}.`)
      setAction(null)
    } catch {
      setActionError(renaming ? 'Could not rename this workflow. Try again.' : 'Could not archive this workflow. Try again.')
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="page wf-page">
      <PageHeader className="wf-heading">
        <h1>My workflows</h1>
        <Button className="wf-authoring" size="small" variant="contained" onClick={create}>Create workflow</Button>
      </PageHeader>
      <p className="wf-narrow-note muted">Use a wider screen to create or edit workflows.</p>

      {isMock && (
        <div className="wf-list-controls">
          <label className="wf-field">
            Search loaded workflows
            <input ref={searchField} type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
          <label className="wf-field">
            Sort loaded workflows
            <select value={sort} onChange={(event) => setSort(event.target.value)}>
              <option value="newest">Newest first</option>
              <option value="name">Name A–Z</option>
            </select>
          </label>
        </div>
      )}
      {notice && <Feedback kind="status">{notice}</Feedback>}

      {visibleItems.length > 0 && (
        <Panel className="wf-table-wrap">
          <table className="wf-table" role="table" aria-label="Saved workflows">
            <thead role="rowgroup">
              <tr role="row"><th scope="col">Name</th><th scope="col">Version</th><th scope="col">Created</th><th scope="col"><span className="wf-sr">Actions</span></th></tr>
            </thead>
            <tbody role="rowgroup">
              {visibleItems.map((workflow) => {
                const version = workflow.latest_version
                return (
                  <tr key={workflow.id} role="row">
                    <th scope="row" role="rowheader">
                      {workflow.name}
                      {workflow.archived_at && <small className="muted">Archived</small>}
                    </th>
                    <td role="cell"><span className="wf-card-label" aria-hidden="true">Version </span>{version ? `v${version.version}` : '—'}</td>
                    <td role="cell"><span className="wf-card-label" aria-hidden="true">Created </span><time dateTime={workflow.created_at}>{createdDate(workflow.created_at)}</time></td>
                    <td role="cell">
                      <div className="wf-row-actions">
                        <Button
                          className="wf-authoring"
                          size="small"
                          variant="text"
                          onClick={() => navigate(`/workflows/${encodeURIComponent(workflow.id)}/edit`)}
                          aria-label={`Edit ${workflow.name}`}
                        >Edit</Button>
                        {version && (
                          <Button
                            size="small"
                            variant="text"
                            onClick={() => pickFileAndOpenLaunch(workflow.id, version.id, navigate, capabilities)}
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
                        {isMock && (
                          <>
                            <Button size="small" disabled={loading} onClick={() => openAction('rename', workflow)}
                              aria-label={`Rename ${workflow.name}`}>Rename</Button>
                            <Button size="small" disabled={loading} onClick={() => openAction('archive', workflow)}
                              aria-label={`Archive ${workflow.name}`}>Archive</Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Panel>
      )}

      {loading && <Panel className="wf-state" role="status">Loading your saved workflows…</Panel>}

      {error && (
        <Panel className="wf-state" role="alert">
          <strong>Workflows could not be loaded</strong>
          <p className="muted">Check your connection and try again.</p>
          <Button
            size="small"
            variant="outlined"
            onClick={() => cursor !== null ? void loadMore() : setInitialLoad((value) => value + 1)}
          >Try again</Button>
        </Panel>
      )}

      {!loading && !error && items.length === 0 && cursor === null && (
        <Panel className="wf-state">
          <strong>No workflows yet</strong>
          <p className="muted">Create a workflow to start processing {capabilities.kinds.includes('IMAGE') ? 'CSV or image' : 'CSV'} files.</p>
          <Button className="wf-authoring" size="small" variant="contained" onClick={create}>Create workflow</Button>
        </Panel>
      )}
      {!loading && !error && isMock && search.trim() && visibleItems.length === 0 && items.length > 0 && (
        <Panel className="wf-state" role="status">No matches in loaded workflows.</Panel>
      )}

      {!loading && !error && cursor !== null && (
        <Button size="small" variant="outlined" onClick={() => void loadMore()}>Load more</Button>
      )}
      {isMock && (
        <Dialog
          open={action !== null}
          aria-labelledby="workflow-action-title"
          onClose={() => !pending && setAction(null)}
          slotProps={{ transition: { onExited: () => {
            if (focusSearchOnClose.current) searchField.current?.focus()
            focusSearchOnClose.current = false
          } } }}
        >
          <form className="wf-dialog" onSubmit={submitAction}>
            <DialogTitle id="workflow-action-title">
              {action?.kind === 'rename' ? 'Rename workflow' : 'Archive workflow'}
            </DialogTitle>
            <DialogContent>
              {action?.kind === 'rename' ? (
                <label className="wf-field">
                  Workflow name
                  <input autoFocus value={name} onChange={(event) => setName(event.target.value)}
                    disabled={pending} aria-required="true" aria-invalid={Boolean(actionError && !name.trim())} />
                </label>
              ) : (
                <p>Archive {action?.workflow.name}? The workflow leaves the active list. Saved versions and previous runs stay available.</p>
              )}
              {actionError && <Feedback kind="alert" className="wf-field-error">{actionError}</Feedback>}
            </DialogContent>
            <DialogActions>
              <Button autoFocus={action?.kind === 'archive'} disabled={pending} onClick={() => setAction(null)}>Cancel</Button>
              <Button type="submit" variant="contained" disabled={pending}>
                {action?.kind === 'rename' ? (pending ? 'Saving…' : 'Save name') : (pending ? 'Archiving…' : 'Archive workflow')}
              </Button>
            </DialogActions>
          </form>
        </Dialog>
      )}
    </section>
  )
}
