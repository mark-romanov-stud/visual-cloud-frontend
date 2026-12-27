import { useState, type MouseEvent } from 'react'
import { IconButton, Menu, MenuItem, Tooltip } from '@mui/material'
import { MoreHorizontal, Play } from 'lucide-react'
import type { WorkflowCard } from '../contracts/workflows'
import { WorkflowCardSummary } from './WorkflowCardSummary'
import { Panel } from '../shared/ui'

const date = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' })
function createdDate(value: string) {
  const parsed = new Date(value)
  return Number.isNaN(parsed.valueOf()) ? '—' : date.format(parsed)
}

type Action = 'run-file' | 'rename' | 'archive'
export interface LibraryActions {
  edit: (workflow: WorkflowCard) => void
  open: (workflow: WorkflowCard) => void
  action: (kind: Action, workflow: WorkflowCard) => void
  canManage: boolean
  loading: boolean
}

function WorkflowTitle({ workflow, edit }: { workflow: WorkflowCard; edit: LibraryActions['edit'] }) {
  return <button type="button" className="wf-title-button" onClick={() => edit(workflow)}
    aria-label={'Edit ' + workflow.name}>{workflow.name}</button>
}

function WorkflowActions({ workflow, actions }: { workflow: WorkflowCard; actions: LibraryActions }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const saved = Boolean(workflow.latest_version)
  const hasMenu = saved || actions.canManage
  function select(kind: Action) {
    setAnchor(null)
    actions.action(kind, workflow)
  }
  return <div className="wf-row-actions">
    <Tooltip title={saved ? 'Prepare run' : 'Save a version first'}>
      <span className="wf-play-wrap"><IconButton aria-label={'Open ' + workflow.name} size="medium"
        onClick={() => actions.open(workflow)} disabled={!saved}><Play size={19} aria-hidden="true" fill="currentColor" /></IconButton></span>
    </Tooltip>
    {hasMenu && <>
      <IconButton aria-label={'Actions for ' + workflow.name} aria-haspopup="menu" aria-expanded={Boolean(anchor)}
        onClick={(event: MouseEvent<HTMLButtonElement>) => setAnchor(event.currentTarget)}><MoreHorizontal size={20} aria-hidden="true" /></IconButton>
      <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}>
        {saved && <MenuItem onClick={() => select('run-file')}>Run with new file…</MenuItem>}
        {actions.canManage && <MenuItem disabled={actions.loading} onClick={() => select('rename')}>Rename</MenuItem>}
        {actions.canManage && <MenuItem disabled={actions.loading} onClick={() => select('archive')}>Archive</MenuItem>}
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
        <footer><span>{workflow.latest_version ? 'v' + workflow.latest_version.version : 'No saved version'}</span>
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
