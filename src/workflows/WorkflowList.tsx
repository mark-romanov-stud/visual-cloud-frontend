import { Feedback, PageHeader, Panel } from '../shared/ui';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Tooltip, useMediaQuery } from '@mui/material'
import { useRef, useState, type FormEvent } from 'react'
import { LayoutGrid, List, Plus } from 'lucide-react'
import { isMock } from '../api'
import type { InputCapabilities } from '../contracts/capabilities'
import { pickFileAndOpenLaunch } from '../launch/file-picker'
import { launchPath, updateMockWorkflow, type Workflow } from './api'
import type { WorkflowListSort } from '../contracts/workflows'
import { useWorkflowLibrary } from './useWorkflowLibrary'
import { WorkflowLibraryItems } from './WorkflowLibraryItems'
import { NewWorkflowDialog } from './NewWorkflowDialog'
import type { WorkflowDraftSeed } from './draft-seed'
import './workflows.css'

interface Props {
  navigate: (path: string) => void
  capabilities: InputCapabilities
  userId: string
  createDraft: (seed: WorkflowDraftSeed) => void
}

type Layout = 'grid' | 'list'
function storedLayout(userId: string, key: string): Layout {
  try { return localStorage.getItem('vcp.library.' + userId + '.' + key) === 'grid' ? 'grid' : 'list' } catch { return 'list' }
}

export function WorkflowList({ navigate, capabilities, createDraft, userId }: Props) {
  const phone = useMediaQuery('(max-width: 689px)')
  const breakpoint = phone ? 'phone' : 'desktop'
  const [views, setViews] = useState(() => ({ phone: storedLayout(userId, 'phone'), desktop: storedLayout(userId, 'desktop') }))
  const [creating, setCreating] = useState(false)
  function changeView(next: Layout) {
    setViews(previous => ({ ...previous, [breakpoint]: next }))
    try { localStorage.setItem('vcp.library.' + userId + '.' + breakpoint, next) } catch { /* Optional display preference. */ }
  }
  const searchField = useRef<HTMLInputElement | null>(null)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('newest')
  const q = isMock ? '' : search.trim()
  const serverSort = isMock || sort === 'newest' ? undefined : sort as WorkflowListSort
  const { items, setItems, cursor, error, loading, supportsServerQuery, loadMore, refresh } = useWorkflowLibrary(q, serverSort)
  const [action, setAction] = useState<{ kind: 'rename' | 'archive'; workflow: Workflow } | null>(null)
  const [name, setName] = useState('')
  const [actionError, setActionError] = useState('')
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const focusSearchOnClose = useRef(false)

  const create = () => setCreating(true)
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
        <Button size="small" variant="contained" startIcon={<Plus size={18} aria-hidden="true" />} onClick={create}>New workflow</Button>
      </PageHeader>


      <div className="wf-list-controls">
        {(isMock || supportsServerQuery) && <>
          <label className="wf-field">
            {isMock ? 'Search loaded workflows' : 'Search workflows'}
            <input ref={searchField} type="search" maxLength={isMock ? undefined : 120} value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
          <label className="wf-field">
            {isMock ? 'Sort loaded workflows' : 'Sort workflows'}
            <select value={sort} onChange={(event) => setSort(event.target.value)}>
              <option value="newest">Newest first</option>
              {isMock ? <option value="name">Name A–Z</option> : <>
                <option value="created_asc">Oldest first</option>
                <option value="name_asc">Name A–Z</option>
                <option value="name_desc">Name Z–A</option>
                <option value="steps_asc">Fewest steps</option>
                <option value="steps_desc">Most steps</option>
              </>}
            </select>
          </label>
        </>}
        <div className="wf-view-controls" role="group" aria-label="View">
          <Tooltip title="Grid view"><IconButton aria-label="Grid view" aria-pressed={views[breakpoint] === 'grid'} onClick={() => changeView('grid')}><LayoutGrid size={19} aria-hidden="true" /></IconButton></Tooltip>
          <Tooltip title="List view"><IconButton aria-label="List view" aria-pressed={views[breakpoint] === 'list'} onClick={() => changeView('list')}><List size={19} aria-hidden="true" /></IconButton></Tooltip>
        </div>
      </div>
      {notice && <Feedback kind="status">{notice}</Feedback>}

      {visibleItems.length > 0 && <WorkflowLibraryItems items={visibleItems} layout={views[breakpoint]} actions={{
        canManage: isMock, loading,
        edit: workflow => navigate('/workflows/' + encodeURIComponent(workflow.id) + '/edit'),
        open: workflow => workflow.latest_version && navigate(launchPath(workflow.id, workflow.latest_version.id)),
        action: (kind, workflow) => {
          if (kind === 'run-file') {
            if (workflow.latest_version) pickFileAndOpenLaunch(workflow.id, workflow.latest_version.id, navigate, capabilities)
          } else openAction(kind, workflow)
        },
      }} />}
      {creating && <NewWorkflowDialog capabilities={capabilities} close={() => setCreating(false)}
        create={seed => { setCreating(false); createDraft(seed) }} />}
      {loading && <Panel className="wf-state" role="status">Loading your saved workflows…</Panel>}

      {error && (
        <Panel className="wf-state" role="alert">
          <strong>Workflows could not be loaded</strong>
          <p className="muted">Check your connection and try again.</p>
          <Button
            size="small"
            variant="outlined"
            onClick={() => cursor !== null ? void loadMore() : refresh()}
          >Try again</Button>
        </Panel>
      )}

      {!loading && !error && items.length === 0 && cursor === null && !q && (
        <Panel className="wf-state">
          <strong>No workflows yet</strong>
          <p className="muted">Create a workflow to start processing {capabilities.kinds.includes('IMAGE') ? 'CSV or image' : 'CSV'} files.</p>
        </Panel>
      )}
      {!loading && !error && !isMock && q && items.length === 0 && cursor === null && (
        <Panel className="wf-state" role="status">No matching workflows.</Panel>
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
