import { useRef, useState } from 'react'
import { useMediaQuery } from '@mui/material'
import { Pin } from 'lucide-react'
import { Link } from '../app/Link'
import { getPath } from '../app/location'
import { useLibraryScope } from './WorkflowLibraryProvider'
import { useWorkflowLibrary } from './useWorkflowLibrary'
import './pinned-navigation.css'

/** Pinned navigation always has its own unfiltered cursor chain. */
export function PinnedWorkflowNavigation({ collapsed, focused }: { collapsed: boolean; focused: boolean }) {
  const { pinSupport, probePins } = useLibraryScope()
  const { items, loading, error, refresh } = useWorkflowLibrary('', undefined, 'pinned', probePins, true)
  const phone = useMediaQuery('(max-width: 689px)')
  const compact = !phone && (collapsed || focused)
  const trigger = useRef<HTMLButtonElement>(null)
  const [disclosed, setDisclosed] = useState(false)
  const current = getPath() === '/workflows/pinned'
  if (!pinSupport) return <button type="button" className="workspace-link workspace-disabled" aria-disabled="true" title="Pinned — not available yet">
    <Pin size={20} aria-hidden="true" /><span className="nav-label">Pinned</span>
  </button>

  const list = <>
    <ul className="pinned-workflow-names" aria-label="Pinned workflows">
      {items.filter(card => card.is_pinned === true && card.archived_at === null).map(card =>
        <li key={card.id}><Link to={'/workflows/' + encodeURIComponent(card.id) + '/edit'}>{card.name}</Link></li>)}
    </ul>
    {loading && <span className="pinned-navigation-status" role="status">Loading pins…</span>}
    {!loading && !error && !items.length && <span className="pinned-navigation-status">No pinned workflows</span>}
    {error && <button className="pinned-navigation-retry" type="button" onClick={refresh}>Retry pins</button>}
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
      <Pin size={20} aria-hidden="true" /><span className="nav-label">Pinned</span>
    </button>
    {disclosed && <div className="pinned-navigation-popover">
      <Link to="/workflows/pinned" current={current}>Open pinned library</Link>
      {list}
    </div>}
  </div>
  return <div className="pinned-navigation">
    <Link to="/workflows/pinned" current={current} className="workspace-link" label="Pinned">
      <Pin size={20} aria-hidden="true" /><span className="nav-label">Pinned</span>
    </Link>
    {!phone && list}
  </div>
}
