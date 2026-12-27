import { useState, type MouseEvent } from 'react'
import { IconButton, Menu, MenuItem, Tooltip } from '@mui/material'
import { MoreHorizontal, Pin, Play } from 'lucide-react'
import type { WorkflowCard } from '../contracts/workflows'
import { WorkflowCardSummary } from './WorkflowCardSummary'
import { Panel } from '../shared/ui'
import type { ManagementAction } from './WorkflowActionDialog'

const date = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' })
function createdDate(value: string) {
  const parsed = new Date(value)
  return Number.isNaN(parsed.valueOf()) ? '—' : date.format(parsed)
}

export type LibraryAction = 'run-file' | 'pin' | ManagementAction
export interface LibraryActions {
  edit: (workflow: WorkflowCard) => void
  open: (workflow: WorkflowCard) => void
  action: (kind: LibraryAction, workflow: WorkflowCard) => void
  canManage: boolean
  canCopy: boolean
  canPin: boolean
  loading: boolean
  locked: ReadonlySet<string>
}

function WorkflowTitle({ workflow, edit }: { workflow: WorkflowCard; edit: LibraryActions['edit'] }) {
  if (workflow.archived_at !== null) return <strong>{workflow.name}</strong>
  return <button type="button" className="wf-title-button" onClick={() => edit(workflow)}
    aria-label={'Edit ' + workflow.name}>{workflow.name}
    {workflow.is_pinned === true && <Pin size={14} className="wf-pin-indicator" aria-hidden="true" />}
    {workflow.is_pinned === true && <span className="wf-sr">Pinned</span>}
  </button>
}

function WorkflowActions({ workflow, actions }: { workflow: WorkflowCard; actions: LibraryActions }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const archived = workflow.archived_at !== null
  const saved = Boolean(workflow.latest_version) && !archived
  const canPin = actions.canPin && !archived && workflow.is_pinned !== undefined
  const hasMenu = saved || actions.canManage || canPin
  const mutating = actions.loading || actions.locked.has(workflow.id)
  function select(kind: LibraryAction) {
    setAnchor(null)
    actions.action(kind, workflow)
  }
  return <div className="wf-row-actions">
    {!archived && <Tooltip title={saved ? 'Prepare run' : 'Save a version first'}>
      <span className="wf-play-wrap"><IconButton aria-label={'Open ' + workflow.name} size="medium"
        onClick={() => actions.open(workflow)} disabled={!saved}><Play size={19} aria-hidden="true" fill="currentColor" /></IconButton></span>
    </Tooltip>}
    {hasMenu && <>
      <IconButton aria-label={'Actions for ' + workflow.name} aria-haspopup="menu" aria-expanded={Boolean(anchor)}
        onClick={(event: MouseEvent<HTMLButtonElement>) => setAnchor(event.currentTarget)}><MoreHorizontal size={20} aria-hidden="true" /></IconButton>
      <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}>
        {saved && <MenuItem onClick={() => select('run-file')}>Run with new file…</MenuItem>}
        {canPin && <MenuItem disabled={mutating} onClick={() => select('pin')}>{workflow.is_pinned ? 'Unpin' : 'Pin'}</MenuItem>}
        {actions.canManage && !archived && <MenuItem disabled={mutating} onClick={() => select('rename')}>Rename</MenuItem>}
        {actions.canManage && actions.canCopy && saved && <MenuItem disabled={mutating} onClick={() => select('copy')}>Copy</MenuItem>}
        {actions.canManage && !archived && <MenuItem disabled={mutating} onClick={() => select('archive')}>Archive</MenuItem>}
        {actions.canManage && archived && <MenuItem disabled={mutating} onClick={() => select('restore')}>Restore</MenuItem>}
      </Menu>
    </>}
  </div>
}

export function WorkflowLibraryItems({ items, layout, actions }: {
  items: WorkflowCard[]; layout: 'grid' | 'list'; actions: LibraryActions
}) {
  if (layout === 'grid') return <ul className="wf-library-grid" aria-label="Saved workflows">
    {items.map(workflow => <li key={workflow.id}>
      <article className="wf-library-card" aria-label={workflow.name}>
        <header><WorkflowTitle workflow={workflow} edit={actions.edit} /><WorkflowActions workflow={workflow} actions={actions} /></header>
        {workflow.summary && <WorkflowCardSummary summary={workflow.summary} />}
        <footer><span>{workflow.latest_version ? 'v' + workflow.latest_version.version : 'No saved version'}{workflow.archived_at && ' · Archived'}</span>
          <time dateTime={workflow.created_at}>{createdDate(workflow.created_at)}</time></footer>
      </article>
    </li>)}
  </ul>
  return <Panel className="wf-table-wrap">
    <table className="wf-table" role="table" aria-label="Saved workflows">
      <thead><tr><th scope="col">Name</th><th scope="col">Version</th><th scope="col">Created</th><th scope="col"><span className="wf-sr">Actions</span></th></tr></thead>
      <tbody>{items.map(workflow => <tr key={workflow.id} role="row">
        <th scope="row" role="rowheader"><WorkflowTitle workflow={workflow} edit={actions.edit} />
          {workflow.archived_at && <small className="muted">Archived</small>}
          {workflow.summary && <WorkflowCardSummary summary={workflow.summary} />}
        </th>
        <td role="cell"><span className="wf-card-label" aria-hidden="true">Version </span>{workflow.latest_version ? 'v' + workflow.latest_version.version : '—'}</td>
        <td role="cell"><span className="wf-card-label" aria-hidden="true">Created </span><time dateTime={workflow.created_at}>{createdDate(workflow.created_at)}</time></td>
        <td role="cell"><WorkflowActions workflow={workflow} actions={actions} /></td>
      </tr>)}</tbody>
    </table>
  </Panel>
}
