import { Button, DialogActions, DialogContent, DialogTitle, Menu, MenuItem } from '@mui/material'
import { Plus, Workflow } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { AdaptivePanel, operationIcons } from '../../shared/ui'
import type { Operation } from '../api'
import { WorkflowCanvas } from './WorkflowCanvas'
import { WorkflowInspector } from './WorkflowInspector'
import type { useWorkflowEditor } from './useWorkflowEditor'

type Controller = ReturnType<typeof useWorkflowEditor>
type CatalogAnchor = { element: HTMLElement } | { top: number; left: number }

export function DesktopWorkflowEditor({ editor }: { editor: Controller }) {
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

  return <div className="wf-desktop-editor" ref={surface}>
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
      slotProps={{ transition: { onExited: () => {
        if (pendingAdd.current) { pendingAdd.current = false; setOpenAfterAdd(true) }
      } } }}>
      {editor.visibleOperations.map(operation => {
        const Icon = operationIcons.get(operation.code) ?? Workflow
        return <MenuItem key={operation.id} disabled={editor.nodes.length >= 30 || editor.saving}
          aria-label={`Add ${operation.title} block`} onClick={() => add(operation)}>
          <Icon size={18} aria-hidden="true" />{operation.title}
        </MenuItem>
      })}
    </Menu>
    {editor.current && settings && <AdaptivePanel open onClose={() => setSettings(null)} anchor={settings} placement="side" labelledBy="desktop-block-title">
      <DialogTitle id="desktop-block-title">Block settings</DialogTitle>
      <DialogContent>
        <WorkflowInspector current={editor.current} selectedErrors={editor.selectedErrors} ordered={editor.ordered}
          saving={editor.saving} changeBlockTitle={editor.changeBlockTitle} changeParameter={editor.changeParameter}
          removeBlock={removeBlock} moveBlock={editor.moveBlock} />
      </DialogContent>
      <DialogActions><Button onClick={() => setSettings(null)}>Done</Button></DialogActions>
    </AdaptivePanel>}
  </div>
}
