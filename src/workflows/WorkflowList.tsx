import { Feedback, PageHeader, Panel } from '../shared/ui'
import { Button, IconButton, Tooltip, useMediaQuery } from '@mui/material'
import { lazy, Suspense, useRef, useState } from 'react'
import { LayoutGrid, List, Plus } from 'lucide-react'
import { ApiError, isMock } from '../api'
import type { SessionCapabilities } from '../auth/session'
import { pickFileAndOpenLaunch } from '../launch/file-picker'
import { launchPath } from './api'
import type { WorkflowListSort, WorkflowSection } from '../contracts/workflows'
import { useWorkflowLibrary } from './useWorkflowLibrary'
import { WorkflowLibraryItems } from './WorkflowLibraryItems'
import type { ManagementSelection } from './WorkflowActionDialog'
import { useLibraryScope } from './WorkflowLibraryProvider'
import { NewWorkflowDialog } from './NewWorkflowDialog'
import type { WorkflowDraftSeed } from './draft-seed'
import './workflows.css'

const WorkflowActionDialog = lazy(() => import('./WorkflowActionDialog').then(module => ({ default: module.WorkflowActionDialog })))

interface Props {
  navigate: (path: string) => void
  capabilities: SessionCapabilities
  userId: string
  createDraft: (seed: WorkflowDraftSeed) => void
  section: WorkflowSection
}

type Layout = 'grid' | 'list'
function storedLayout(userId: string, key: string): Layout {
  try { return localStorage.getItem('vcp.library.' + userId + '.' + key) === 'grid' ? 'grid' : 'list' } catch { return 'list' }
}

const sectionTitles: Record<WorkflowSection, string> = {
  active: 'My workflows', pinned: 'Pinned workflows', archive: 'Archived workflows',
}
const sectionPath: Record<WorkflowSection, string> = {
  active: '/workflows', pinned: '/workflows/pinned', archive: '/workflows/archive',
}

export function WorkflowList({ navigate, capabilities, createDraft, userId, section }: Props) {
  const { pinSupport, locked, togglePin } = useLibraryScope()
  const managementEnabled = !isMock && capabilities.workflowManagement
  const available = section === 'active' || (section === 'pinned' ? !isMock && pinSupport : managementEnabled)
  const queryEnabled = section === 'active' || (section === 'pinned' ? !isMock : managementEnabled)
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
  const { items, cursor, error, loading, supportsServerQuery, loadMore, refresh } = useWorkflowLibrary(q, serverSort, section, queryEnabled)
  const [action, setAction] = useState<ManagementSelection | null>(null)
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')

  const visibleItems = isMock ? items.filter(workflow =>
    workflow.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  ) : items
  if (isMock && sort === 'name') visibleItems.sort((a, b) => a.name.localeCompare(b.name))

  return (
    <section className="page wf-page">
      <PageHeader className="wf-heading">
        <h1>{sectionTitles[section]}</h1>
        {section === 'active' && <Button size="small" variant="contained" startIcon={<Plus size={18} aria-hidden="true" />} onClick={() => setCreating(true)}>New workflow</Button>}
      </PageHeader>

      {(pinSupport || managementEnabled) && <nav className="wf-section-controls" aria-label="Workflow library sections">
        {(['active', ...(pinSupport ? ['pinned'] : []), ...(managementEnabled ? ['archive'] : [])] as WorkflowSection[]).map(value =>
          <Button key={value} aria-current={section === value ? 'page' : undefined}
            variant={section === value ? 'contained' : 'text'} onClick={() => navigate(sectionPath[value])}>
            {value === 'active' ? 'All workflows' : value === 'pinned' ? 'Pinned' : 'Archive'}
          </Button>)}
      </nav>}

      {!available && <Panel className="wf-state" role="status">This section is not available in the current session.</Panel>}
      {available && <>
        <div className="wf-list-controls">
          {(isMock || supportsServerQuery || section !== 'active') && <>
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
        {actionError && <Feedback kind="alert">{actionError}</Feedback>}
        {visibleItems.length > 0 && <WorkflowLibraryItems items={visibleItems} layout={views[breakpoint]} actions={{
          canManage: isMock || managementEnabled, canCopy: managementEnabled, canPin: !isMock, loading: loading || error, locked,
          edit: workflow => navigate('/workflows/' + encodeURIComponent(workflow.id) + '/edit'),
          open: workflow => workflow.latest_version && navigate(launchPath(workflow.id, workflow.latest_version.id)),
          action: (kind, workflow) => {
            setNotice('')
            setActionError('')
            if (kind === 'run-file') {
              if (workflow.latest_version) pickFileAndOpenLaunch(workflow.id, workflow.latest_version.id, navigate, capabilities)
            } else if (kind === 'pin') {
              void togglePin(workflow).catch(failure => setActionError(failure instanceof ApiError && failure.status === 404
                ? 'Workflow is unavailable.' : 'The pin could not be updated. The previous state has been restored.'))
            } else setAction({ kind, workflow })
          },
        }} />}
        {creating && <NewWorkflowDialog capabilities={capabilities} close={() => setCreating(false)}
          create={seed => { setCreating(false); createDraft(seed) }} />}
        {loading && <Panel className="wf-state" role="status">Loading your saved workflows…</Panel>}

        {error && <Panel className="wf-state" role="alert">
          <strong>Workflows could not be loaded</strong>
          <p className="muted">Check your connection and try again.</p>
          <Button size="small" variant="outlined" onClick={() => cursor !== null ? void loadMore() : refresh()}>Try again</Button>
        </Panel>}

        {!loading && !error && items.length === 0 && cursor === null && !q && <Panel className="wf-state">
          <strong>{section === 'active' ? 'No workflows yet' : section === 'pinned' ? 'No pinned workflows' : 'No archived workflows'}</strong>
          {section === 'active' && <p className="muted">Create a workflow to start processing {capabilities.kinds.includes('IMAGE') ? 'CSV or image' : 'CSV'} files.</p>}
        </Panel>}
        {!loading && !error && !isMock && q && items.length === 0 && cursor === null && <Panel className="wf-state" role="status">No matching workflows.</Panel>}
        {!loading && !error && isMock && search.trim() && visibleItems.length === 0 && items.length > 0 && <Panel className="wf-state" role="status">No matches in loaded workflows.</Panel>}
        {!loading && !error && cursor !== null && <Button size="small" variant="outlined" onClick={() => void loadMore()}>Load more</Button>}
      </>}
      {action && <Suspense fallback={<Feedback kind="status">Loading workflow action…</Feedback>}><WorkflowActionDialog key={action.kind + ':' + action.workflow.id} selection={action} close={() => setAction(null)}
        onUnavailable={() => { setAction(null); setActionError('Workflow is unavailable.') }}
        onSuccess={(message, focusSearch) => {
          setNotice(message)
          setAction(null)
          if (focusSearch) window.requestAnimationFrame(() => searchField.current?.focus())
        }} /></Suspense>}
    </section>
  )
}
