import { useState, type MouseEvent } from 'react'
import { IconButton, ListSubheader, Menu, MenuItem, Tooltip } from '@mui/material'
import { Archive, Copy, History, MoreHorizontal, Pin, PinOff, Play, RotateCcw, SquarePen } from 'lucide-react'
import type { WorkflowCard } from '../contracts/workflows'
import { WorkflowCardGraph, WorkflowCardSummary, WorkflowOperationChain } from './WorkflowCardSummary'
import { Panel } from '../shared/ui'
import type { ManagementAction } from './WorkflowActionDialog'

const date = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' })
function displayDate(value: string) {
  const parsed = new Date(value)
  return Number.isNaN(parsed.valueOf()) ? '—' : date.format(parsed)
}
const versionLabel = (workflow: WorkflowCard) => workflow.latest_version ? 'v' + workflow.latest_version.version : 'No saved version'
const archiveDate = (workflow: WorkflowCard) => workflow.archived_at ? 'Archived ' + displayDate(workflow.archived_at) : null

export type LibraryAction = 'run-file' | 'pin' | 'history' | ManagementAction
export interface LibraryActions {
  edit: (workflow: WorkflowCard) => void
  open: (workflow: WorkflowCard) => void
  action: (kind: LibraryAction, workflow: WorkflowCard) => void
  canManage: boolean
  jsonToCsv: boolean
  canCopy: boolean
  canCopyArchived: boolean
  canHistory: boolean
  canPin: boolean
  loading: boolean
  locked: ReadonlySet<string>
}

function WorkflowTitle({ workflow, edit }: { workflow: WorkflowCard; edit: LibraryActions['edit'] }) {
  if (workflow.archived_at !== null) return <strong>{workflow.name}</strong>
  return <button type="button" className="wf-title-button" onClick={() => edit(workflow)}
    aria-label={'Edit ' + workflow.name} aria-description={workflow.is_pinned ? 'Pinned workflow' : undefined}>{workflow.name}
  </button>
}

function WorkflowPrimaryAction({ workflow, actions }: { workflow: WorkflowCard; actions: LibraryActions }) {
  const archived = workflow.archived_at !== null
  const saved = Boolean(workflow.latest_version)
  const disabled = archived ? !actions.canManage || actions.loading || actions.locked.has(workflow.id) : !saved
  if (archived && !actions.canManage) return null
  return <Tooltip title={archived ? 'Restore workflow' : saved ? 'Prepare run' : 'Save a version first'}>
    <span className="wf-play-wrap"><IconButton aria-label={(archived ? 'Restore ' : 'Open ') + workflow.name}
      size="medium" className="wf-primary-action" disabled={disabled}
      onClick={() => archived ? actions.action('restore', workflow) : actions.open(workflow)}>
      {archived ? <RotateCcw size={19} strokeWidth={1.8} aria-hidden="true" /> : <Play size={18} aria-hidden="true" fill="currentColor" />}
    </IconButton></span>
  </Tooltip>
}

function WorkflowMenu({ workflow, actions }: { workflow: WorkflowCard; actions: LibraryActions }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const archived = workflow.archived_at !== null
  // Published immutable versions can be copied without reopening an archive.
  const saved = Boolean(workflow.latest_version) && !archived
  const canPin = actions.canPin && !archived && workflow.is_pinned !== undefined
  const canHistory = actions.canHistory && Boolean(workflow.latest_version)
  const hasMenu = saved || actions.canManage || canPin || canHistory
  const mutating = actions.loading || actions.locked.has(workflow.id)
  function select(kind: LibraryAction) {
    setAnchor(null)
    actions.action(kind, workflow)
  }
  if (!hasMenu) return null
  return <>
    <IconButton aria-label={'Actions for ' + workflow.name} aria-haspopup="menu" aria-expanded={Boolean(anchor)}
      className="wf-more-action" onClick={(event: MouseEvent<HTMLButtonElement>) => setAnchor(event.currentTarget)}>
      <MoreHorizontal size={20} aria-hidden="true" />
    </IconButton>
    <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      slotProps={{ paper: { className: 'wf-library-menu' } }}>
      <ListSubheader disableSticky className="wf-menu-caption">{workflow.name} · {displayDate(workflow.archived_at ?? workflow.created_at)}</ListSubheader>
      {!archived && <MenuItem onClick={() => {setAnchor(null); actions.edit(workflow)}}><SquarePen size={17} aria-hidden="true" />Edit workflow</MenuItem>}
      {actions.canManage && archived && <MenuItem disabled={mutating} onClick={() => select('restore')}><RotateCcw size={17} aria-hidden="true" />Restore</MenuItem>}
      {canHistory && <MenuItem onClick={() => select('history')}><History size={17} aria-hidden="true" />Run history</MenuItem>}
      {canPin && <MenuItem disabled={mutating} onClick={() => select('pin')}>{workflow.is_pinned ? <PinOff size={17} aria-hidden="true" /> : <Pin size={17} aria-hidden="true" />}{workflow.is_pinned ? 'Unpin workflow' : 'Pin workflow'}</MenuItem>}
      {actions.canManage && !archived && <MenuItem disabled={mutating} onClick={() => select('rename')}><SquarePen size={17} aria-hidden="true" />Rename</MenuItem>}
      {actions.canManage && actions.canCopy && Boolean(workflow.latest_version) && (!archived || actions.canCopyArchived) && <MenuItem disabled={mutating} onClick={() => select('copy')}><Copy size={17} aria-hidden="true" />Duplicate</MenuItem>}
      {actions.canManage && !archived && <MenuItem disabled={mutating} onClick={() => select('archive')}><Archive size={17} aria-hidden="true" />Archive</MenuItem>}
      {/* B2 acceptance uses the direct native filechooser; keep it in addition to the reference Play route. */}
      {saved && <MenuItem aria-label="Run with new file…" onClick={() => select('run-file')}><Play size={17} aria-hidden="true" />
        <span>Run with new file…
          {actions.jsonToCsv && workflow.summary?.input_kind !== 'IMAGE' && <small className="muted wf-json-note">
            For CSV workflows, the server converts JSON to CSV. Results are CSV.
          </small>}
        </span>
      </MenuItem>}
    </Menu>
  </>
}

export function WorkflowLibraryItems({ items, layout, actions }: {
  items: WorkflowCard[]; layout: 'grid' | 'list'; actions: LibraryActions
}) {
  if (layout === 'grid') return <ul className="wf-library-grid" aria-label="Saved workflows">
    {items.map(workflow => <li key={workflow.id}>
      <article className={'wf-library-card' + (workflow.archived_at ? ' wf-library-card-archived' : '')} aria-label={workflow.name}>
        <header><WorkflowTitle workflow={workflow} edit={actions.edit} /><WorkflowMenu workflow={workflow} actions={actions} /></header>
        <WorkflowCardGraph summary={workflow.summary} saved={Boolean(workflow.latest_version)} />
        <footer>
          <div className="wf-card-details" title={'Created ' + displayDate(workflow.created_at)}>
            {workflow.summary ? <WorkflowCardSummary summary={workflow.summary} version={versionLabel(workflow)} /> : <span>{versionLabel(workflow)}</span>}
            {workflow.archived_at && <time className="wf-archived-date" dateTime={workflow.archived_at}>{archiveDate(workflow)}</time>}
          </div>
          <WorkflowPrimaryAction workflow={workflow} actions={actions} />
        </footer>
      </article>
    </li>)}
  </ul>
  const archived = items.every(item => item.archived_at !== null)
  return <Panel className="wf-table-wrap">
    <table className="wf-table" role="table" aria-label="Saved workflows">
      <colgroup><col /><col /><col /><col /></colgroup>
      <thead><tr><th scope="col">Name</th><th scope="col">Steps</th><th scope="col">{archived ? 'Archived' : 'Created'}</th><th scope="col"><span className="wf-sr">Actions</span></th></tr></thead>
      <tbody>{items.map(workflow => <tr key={workflow.id} role="row">
        <th scope="row" role="rowheader"><WorkflowTitle workflow={workflow} edit={actions.edit} />
          {workflow.summary ? <WorkflowCardSummary summary={workflow.summary} version={versionLabel(workflow)} /> :
            <span className="wf-summary">{versionLabel(workflow)}</span>}
          {workflow.archived_at && <small className="wf-mobile-archived-date" aria-hidden="true">{archiveDate(workflow)}</small>}
        </th>
        <td role="cell" className="wf-table-chain">{workflow.summary && <WorkflowOperationChain summary={workflow.summary} />}</td>
        <td role="cell"><span className="wf-card-label" aria-hidden="true">{archived ? 'Archived ' : 'Created '}</span><time dateTime={workflow.archived_at ?? workflow.created_at}>{displayDate(workflow.archived_at ?? workflow.created_at)}</time></td>
        <td role="cell"><div className="wf-row-actions"><WorkflowPrimaryAction workflow={workflow} actions={actions} /><WorkflowMenu workflow={workflow} actions={actions} /></div></td>
      </tr>)}</tbody>
    </table>
  </Panel>
}
