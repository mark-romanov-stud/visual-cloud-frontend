import { Button, DialogActions, DialogContent, DialogTitle, IconButton, Menu, MenuItem, Popover, useMediaQuery } from '@mui/material'
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { OperationIcon } from '../../shared/ui'
import type { Operation } from '../api'
import { catalogInDisplayOrder } from './catalog'
import { WorkflowCanvas } from './WorkflowCanvas'
import { WorkflowInspector } from './WorkflowInspector'
import type { useWorkflowEditor } from './useWorkflowEditor'

type Controller = ReturnType<typeof useWorkflowEditor>
type CatalogAnchor = { element: HTMLElement } | { top: number; left: number }

export function DesktopWorkflowEditor({ editor }: { editor: Controller }) {
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const [catalog, setCatalog] = useState<CatalogAnchor | null>(null)
  const [settings, setSettings] = useState<HTMLElement | null>(null)
  const [openAfterAdd, setOpenAfterAdd] = useState(false)
  const addButton = useRef<HTMLButtonElement>(null)
  const pendingAdd = useRef(false)
  const surface = useRef<HTMLDivElement>(null)
  const currentId = editor.current?.id

  useEffect(() => {
    if (!openAfterAdd || !currentId) return
    let frame = 0
    let retries = 0
    const locate = () => {
      const anchor = surface.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(currentId)}"] [data-node-settings]`)
      if (anchor) {
        setSettings(anchor)
        setOpenAfterAdd(false)
      } else if (++retries < 30) frame = requestAnimationFrame(locate)
      else setOpenAfterAdd(false)
    }
    frame = requestAnimationFrame(locate)
    return () => cancelAnimationFrame(frame)
  }, [openAfterAdd, currentId])

  function add(operation: Operation) {
    pendingAdd.current = true
    editor.addBlock(operation)
    setCatalog(null)
  }

  function openSettings(id: string, anchor: HTMLElement) {
    editor.selectBlock(id)
    setSettings(anchor)
  }

  function removeBlock(id: string) {
    setSettings(null)
    editor.removeBlock(id)
    requestAnimationFrame(() => addButton.current?.focus())
  }

  return <div className="wf-desktop-editor" data-settings-open={Boolean(editor.current && settings)} ref={surface}>
    <WorkflowCanvas nodeCount={editor.nodes.length} displayNodes={editor.displayNodes} displayEdges={editor.displayEdges}
      saving={editor.saving} changeNodes={editor.changeNodes} changeEdges={editor.changeEdges}
      connect={editor.connect} openSettings={openSettings} clearSelection={editor.clearSelection}
      openCatalogAt={(top, left) => { addButton.current?.focus(); setCatalog({ top, left }) }} />
    <div className={editor.nodes.length ? 'wf-canvas-add' : 'wf-canvas-add wf-canvas-add--first'}>
      <Button ref={addButton} variant="outlined" disabled={editor.saving || editor.nodes.length >= 30}
        startIcon={<Plus size={18} aria-hidden="true" />} aria-haspopup="menu" aria-expanded={Boolean(catalog)}
        onClick={event => setCatalog({ element: event.currentTarget })}>
        {editor.nodes.length ? 'Add node' : 'Add first node'}
      </Button>
      {!editor.nodes.length && <span className="muted">Or right-click anywhere on the canvas</span>}
    </div>
    <Menu open={Boolean(catalog)} anchorEl={catalog && 'element' in catalog ? catalog.element : null}
      anchorReference={catalog && 'top' in catalog ? 'anchorPosition' : 'anchorEl'}
      anchorPosition={catalog && 'top' in catalog ? { top: catalog.top, left: catalog.left } : undefined}
      onClose={() => setCatalog(null)}
      slotProps={{ paper: { className: 'wf-editor-catalog-paper' }, transition: { onExited: () => {
        if (pendingAdd.current) { pendingAdd.current = false; setOpenAfterAdd(true) }
      } } }}>
      {catalogInDisplayOrder(editor.visibleOperations).map(operation => {
        return <MenuItem key={operation.id} disabled={editor.nodes.length >= 30 || editor.saving}
          aria-label={`Add ${operation.title} block`} onClick={() => add(operation)}>
          <OperationIcon code={operation.code} size="compact" />{operation.title}
        </MenuItem>
      })}
    </Menu>
    {editor.current && settings && <Popover open transitionDuration={reducedMotion ? 0 : 'auto'} onClose={() => setSettings(null)} anchorEl={settings}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} transformOrigin={{ vertical: 'top', horizontal: 'center' }}
      marginThreshold={16} slotProps={{ paper: { className: 'wf-desktop-settings-paper', role: 'dialog', 'aria-modal': true,
        'aria-labelledby': 'desktop-block-title' } }}>
      <DialogTitle className="wf-desktop-settings-title">
        <span id="desktop-block-title" className="wf-sr">Block settings</span>
        <OperationIcon code={editor.current.data.operation?.code} size="compact" />
        <span className="wf-sheet-operation-name">{editor.current.data.operation?.title ?? 'Block settings'}</span>
        <IconButton title="Close settings" aria-label="Close settings" onClick={() => setSettings(null)}><X size={18} aria-hidden="true" /></IconButton>
      </DialogTitle>
      <DialogContent className="wf-desktop-settings-content">
        <WorkflowInspector current={editor.current} selectedErrors={editor.selectedErrors}
          saving={editor.saving} changeBlockTitle={editor.changeBlockTitle} changeParameter={editor.changeParameter} />
      </DialogContent>
      <DialogActions className="wf-desktop-settings-actions">
        <Button size="small" color="error" startIcon={<Trash2 size={16} aria-hidden="true" />} disabled={editor.saving}
          onClick={() => currentId && removeBlock(currentId)}>Delete block</Button>
        <div className="wf-desktop-reorder" role="group" aria-label="Step order">
          <IconButton title="Move earlier" aria-label="Move earlier" disabled={editor.saving || editor.ordered[0]?.id === currentId}
            onClick={() => currentId && editor.moveBlock(currentId, -1)}><ArrowUp size={16} aria-hidden="true" /></IconButton>
          <IconButton title="Move later" aria-label="Move later" disabled={editor.saving || editor.ordered.at(-1)?.id === currentId}
            onClick={() => currentId && editor.moveBlock(currentId, 1)}><ArrowDown size={16} aria-hidden="true" /></IconButton>
        </div>
        <Button variant="contained" className="wf-desktop-done" onClick={() => setSettings(null)}>Done</Button>
      </DialogActions>
    </Popover>}
  </div>
}
