import { Feedback, PageHeader, Panel, StructuralSkeleton, PendingIndicator } from '../shared/ui'
import { Button, IconButton, Tooltip, useMediaQuery } from '@mui/material'
import { lazy, Suspense, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { Archive, LayoutGrid, List, Plus, Search, X } from 'lucide-react'
import { historyAvailable } from '../history/availability'
import { workflowHistoryPath } from '../history/model'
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
import { WorkflowSortControl } from './WorkflowSortControl'
import type { WorkflowDraftSeed } from './draft-seed'
import './workflows.css'
import './library-figma.css'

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
  const fallback = 'grid'
  try {
    const stored = localStorage.getItem('vcp.library.' + userId + '.' + key)
    return stored === 'grid' || stored === 'list' ? stored : fallback
  } catch { return fallback }
}

const sectionTitles: Record<WorkflowSection, string> = {
  active: 'Workflows', pinned: 'Pinned', archive: 'Workflows',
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
  const gridViewButton = useRef<HTMLButtonElement>(null)
  const listViewButton = useRef<HTMLButtonElement>(null)
  const focusAfterToggle = useRef<Layout | null>(null)
  useLayoutEffect(() => {
    const next = focusAfterToggle.current
    focusAfterToggle.current = null
    if (!phone || next === null) return
    const target = next === 'grid' ? listViewButton.current : gridViewButton.current
    target?.focus({ preventScroll: true })
  }, [phone, views.phone])
  function changeView(next: Layout, event: MouseEvent<HTMLButtonElement>) {
    if (phone && next !== views.phone && event.detail === 0 && document.activeElement === event.currentTarget) {
      focusAfterToggle.current = next
    }
    setViews(previous => ({ ...previous, [breakpoint]: next }))
    try { localStorage.setItem('vcp.library.' + userId + '.' + breakpoint, next) } catch { /* Optional display preference. */ }
  }
  const searchField = useRef<HTMLInputElement | null>(null)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('newest')
  const q = isMock ? '' : search.trim()
  const serverSort = isMock || sort === 'newest' ? undefined : sort as WorkflowListSort
  const { items, cursor, error, errorMessage, retryBlocked, retryMore, scopedFailure, loaded, loading, supportsServerQuery, loadMore, refresh } = useWorkflowLibrary(q, serverSort, section, queryEnabled)
  const [action, setAction] = useState<ManagementSelection | null>(null)
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')

  const visibleItems = isMock ? items.filter(workflow =>
    workflow.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  ) : items
  if (isMock && sort === 'name') visibleItems.sort((a, b) => a.name.localeCompare(b.name))

  return (
    <section className="page wf-page wf-library-page">
      <PageHeader className="wf-heading">
        <h1 aria-label={section === 'active' ? 'My workflows' : section === 'archive' ? 'Archived workflows' : 'Pinned workflows'}>{sectionTitles[section]}</h1>
        {(section === 'active' || (section === 'archive' && managementEnabled)) && <Button size="small" variant="contained"
          startIcon={<Plus size={18} aria-hidden="true" />} aria-label="New workflow" onClick={() => setCreating(true)}>
          <span>New<span className="wf-new-full"> workflow</span></span>
        </Button>}
      </PageHeader>

      {managementEnabled && section !== 'pinned' && <nav className="wf-section-controls" aria-label="Workflow library sections">
        {(['active', 'archive'] as const).map(value =>
          <Button key={value} aria-current={section === value ? 'page' : undefined} variant="text" disableRipple
            onClick={() => navigate(sectionPath[value])}>
            {value === 'active' ? 'Active' : 'Archived'}
          </Button>)}
      </nav>}

      {!available && <Panel className="wf-state" role="status">This section is not available in the current session.</Panel>}
      {available && <>
        <div className="wf-list-controls">
          {(isMock || supportsServerQuery || section !== 'active') && <>
            <div className="wf-field wf-search-control" data-has-search={Boolean(search)}>
              <label className="wf-sr" htmlFor="workflow-library-search">{isMock ? 'Search loaded workflows' : section === 'archive' ? 'Search archive' : 'Search workflows'}</label>
              <Search size={18} strokeWidth={1.7} aria-hidden="true" />
              <input ref={searchField} id="workflow-library-search" type="search" placeholder={section === 'archive' ? 'Search archive' : 'Search workflows'} maxLength={isMock ? undefined : 120} value={search} onChange={(event) => setSearch(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Escape' && search) {
                    event.preventDefault()
                    setSearch('')
                  }
                }} />
              {search && <IconButton className="wf-search-clear" aria-label="Clear search" onClick={() => {
                setSearch('')
                searchField.current?.focus({ preventScroll: true })
              }}><X size={18} strokeWidth={1.7} aria-hidden="true" /></IconButton>}
            </div>
            <WorkflowSortControl value={sort} local={isMock} change={setSort} />
          </>}
          <div className="wf-view-controls" role="group" aria-label="View">
            <Tooltip title="Grid view"><IconButton ref={gridViewButton} aria-label="Grid view" tabIndex={phone && views[breakpoint] === 'grid' ? -1 : undefined} aria-pressed={views[breakpoint] === 'grid'} onClick={event => changeView('grid', event)}><LayoutGrid size={19} aria-hidden="true" /></IconButton></Tooltip>
            <Tooltip title="List view"><IconButton ref={listViewButton} aria-label="List view" tabIndex={phone && views[breakpoint] === 'list' ? -1 : undefined} aria-pressed={views[breakpoint] === 'list'} onClick={event => changeView('list', event)}><List size={19} aria-hidden="true" /></IconButton></Tooltip>
          </div>
        </div>
        <div className="wf-refresh-feedback">
          {loaded && loading && <Feedback kind="status"><PendingIndicator /> {retryMore ? 'Loading more workflows…' : 'Refreshing saved workflows…'}</Feedback>}
          {loaded && error && <Feedback kind="alert">{errorMessage} {items.length > 0 && !scopedFailure && 'Showing previously loaded workflows.'}
            {!scopedFailure && <Button size="small" disabled={retryBlocked} onClick={() => retryMore ? void loadMore() : refresh()}>Try again</Button>}
          </Feedback>}
        </div>
        {notice && <Feedback kind="status">{notice}</Feedback>}
        {actionError && <Feedback kind="alert">{actionError}</Feedback>}
        {views[breakpoint] === 'list' && search.trim() && loaded && visibleItems.length > 0 && <p className="wf-list-count" role="status">{visibleItems.length} {visibleItems.length === 1 ? 'workflow' : 'workflows'} {cursor !== null || isMock ? 'loaded' : 'found'}</p>}
        {visibleItems.length > 0 && <WorkflowLibraryItems items={visibleItems} layout={views[breakpoint]} actions={{
          jsonToCsv: capabilities.jsonToCsv, canManage: isMock || managementEnabled, canCopy: managementEnabled, canCopyArchived: managementEnabled, canHistory: historyAvailable(capabilities), canPin: !isMock, loading: false, locked,
          edit: workflow => navigate('/workflows/' + encodeURIComponent(workflow.id) + '/edit'),
          open: workflow => workflow.latest_version && navigate(launchPath(workflow.id, workflow.latest_version.id)),
          action: (kind, workflow) => {
            setNotice('')
            setActionError('')
            if (kind === 'history') {
              navigate(workflowHistoryPath(workflow.id))
            } else if (kind === 'run-file') {
              if (workflow.latest_version) pickFileAndOpenLaunch(workflow.id, workflow.latest_version.id, navigate, capabilities, workflow.summary?.input_kind)
            } else if (kind === 'pin') {
              void togglePin(workflow).catch(failure => setActionError(failure instanceof ApiError && failure.status === 404
                ? 'Workflow is unavailable.' : 'The pin could not be updated. The previous state has been restored.'))
            } else setAction({ kind, workflow })
          },
        }} />}
        {creating && <NewWorkflowDialog capabilities={capabilities} close={() => setCreating(false)}
          create={seed => { setCreating(false); createDraft(seed) }} />}
        {loading && !loaded && <StructuralSkeleton label="Loading your saved workflows…" variant={views[breakpoint] === 'grid' ? 'cards' : 'list'} rows={6} />}

        {error && !loaded && <Panel className="wf-state" role="alert">
          <strong>Workflows could not be loaded</strong>
          <p className="muted">{errorMessage}</p>
          {!scopedFailure && <Button size="small" variant="outlined" disabled={retryBlocked} onClick={refresh}>Try again</Button>}
        </Panel>}

        {!loading && !error && items.length === 0 && cursor === null && !q && <Panel role="status" className={"wf-state" + (section === 'archive' ? ' wf-empty-archive' : '')}>
          {section === 'archive' && <span className="wf-empty-archive-icon"><Archive size={24} aria-hidden="true" /></span>}
          <strong>{section === 'active' ? 'No workflows yet' : section === 'pinned' ? 'No pinned workflows' : 'No archived workflows'}</strong>
          {section === 'archive' && <p className="muted">Workflows you archive will appear here. You can restore them at any time.</p>}
          {section === 'active' && <p className="muted">Create a workflow to start processing {capabilities.kinds.includes('IMAGE') ? 'CSV or image' : 'CSV'} files.</p>}
        </Panel>}
        {!loading && !error && !isMock && q && items.length === 0 && cursor === null && <Panel className="wf-state" role="status">No matching workflows.</Panel>}
        {!loading && !error && isMock && search.trim() && visibleItems.length === 0 && items.length > 0 && <Panel className="wf-state" role="status">No matches in loaded workflows.</Panel>}
        {loaded && !error && cursor !== null && <Button size="small" variant="outlined" disabled={loading} aria-busy={loading} startIcon={loading && retryMore ? <PendingIndicator /> : undefined} onClick={() => void loadMore()}>Load more</Button>}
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
