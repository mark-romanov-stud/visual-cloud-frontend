import { useId, useRef, useState } from 'react'
import { useMediaQuery } from '@mui/material'
import { ChevronDown } from 'lucide-react'
import { NavigationIcon } from '../app/NavigationIcon'
import { StructuralSkeleton, PendingIndicator } from '../shared/ui'
import { Link } from '../app/Link'
import { getPath } from '../app/location'
import { useLibraryScope } from './WorkflowLibraryProvider'
import { useWorkflowLibrary } from './useWorkflowLibrary'
import './pinned-navigation.css'

/** Pinned navigation always has its own unfiltered cursor chain. */
export function PinnedWorkflowNavigation({ collapsed, focused }: { collapsed: boolean; focused: boolean }) {
  const { pinSupport, probePins } = useLibraryScope()
  const { items, loaded, loading, error, errorMessage, retryBlocked, refresh } = useWorkflowLibrary('', undefined, 'pinned', probePins, true)
  const phone = useMediaQuery('(max-width: 689px)')
  const compact = !phone && (collapsed || focused)
  const trigger = useRef<HTMLButtonElement>(null)
  const [disclosed, setDisclosed] = useState(false)
  const [expanded, setExpanded] = useState(true)
  const listId = useId()
  const current = getPath() === '/workflows/pinned'
  if (!pinSupport) return <button type="button" className="workspace-link workspace-disabled" aria-disabled="true" title="Pinned — not available yet">
    <NavigationIcon name="pinned" /><span className="nav-label">Pinned</span>
  </button>

  const list = <>
    <ul className="pinned-workflow-names" aria-label="Pinned workflows">
      {items.filter(card => card.is_pinned === true && card.archived_at === null).map(card =>
        <li key={card.id}><Link to={'/workflows/' + encodeURIComponent(card.id) + '/edit'}>{card.name}</Link></li>)}
    </ul>
    {loading && !loaded && <div className="pinned-navigation-loading"><StructuralSkeleton label="Loading pins…" variant="list" rows={2} /></div>}
    {loading && loaded && <span className="pinned-navigation-status" role="status"><PendingIndicator /> Refreshing pins…</span>}
    {!loading && !error && !items.length && <span className="pinned-navigation-status">No pinned workflows</span>}
    {error && <div className="pinned-navigation-status" role="alert"><span>{errorMessage}</span> <button className="pinned-navigation-retry" type="button" disabled={retryBlocked} onClick={refresh}>Retry pins</button></div>}
  </>
  if (compact) return <div className="pinned-navigation pinned-navigation--compact"
    onMouseEnter={() => setDisclosed(true)} onMouseLeave={event => {
      if (!event.currentTarget.contains(document.activeElement)) setDisclosed(false)
    }} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDisclosed(false)
    }} onKeyDown={event => {
      if (event.key === 'Escape') { trigger.current?.focus(); setDisclosed(false); event.stopPropagation() }
    }}>
    <button ref={trigger} type="button" className="workspace-link" aria-label="Pinned" aria-expanded={disclosed}
      aria-current={current ? 'page' : undefined} onFocus={() => setDisclosed(true)} onClick={() => setDisclosed(true)}>
      <NavigationIcon name="pinned" /><span className="nav-label">Pinned</span>
    </button>
    {disclosed && <div className="pinned-navigation-popover">
      <Link to="/workflows/pinned" current={current} label="Open pinned library">Pinned workflows</Link>
      {list}
    </div>}
  </div>
  return <div className="pinned-navigation">
    {phone ? <Link to="/workflows/pinned" current={current} className="workspace-link" label="Pinned">
      <NavigationIcon name="pinned" /><span className="nav-label">Pinned</span>
    </Link> : <>
      <div className="pinned-navigation-heading">
        <div className="pinned-navigation-controls">
          <Link to="/workflows/pinned" current={current} className="workspace-link" label="Pinned"><span className="nav-label">Pinned</span></Link>
          <button type="button" className="pinned-navigation-disclosure" aria-label={expanded ? 'Collapse pinned workflows' : 'Expand pinned workflows'}
            aria-expanded={expanded} aria-controls={listId} onClick={() => setExpanded(value => !value)}><ChevronDown size={16} aria-hidden="true" /></button>
        </div>
      </div>
      <div id={listId} hidden={!expanded}>{expanded && list}</div>
    </>}
  </div>
}
