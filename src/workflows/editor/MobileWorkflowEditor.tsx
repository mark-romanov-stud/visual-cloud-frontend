import { useId, useRef, useState } from 'react'
import { Button, DialogActions, DialogContent, DialogTitle, IconButton } from '@mui/material'
import { ArrowDown, ArrowUp, ChevronRight, Plus, Trash2, Workflow, X } from 'lucide-react'
import { AdaptivePanel, OperationIcon } from '../../shared/ui'
import { BlockParameters, Field } from './BlockParameters'
import { fieldDiagnostic } from './diagnostics'
import { catalogInDisplayOrder } from './catalog'
import { MAX_BLOCKS } from './draft-model'
import type { useWorkflowEditor } from './useWorkflowEditor'
import './mobile-editor.css'

type Sheet = 'catalog' | 'settings' | null

export function MobileWorkflowEditor({ editor }: { editor: ReturnType<typeof useWorkflowEditor> }) {
  const [sheet, setSheet] = useState<Sheet>(null)
  const titleId = useId()
  const addButton = useRef<HTMLButtonElement>(null)
  const { current, ordered, saving, selectedErrors, visibleOperations, kind } = editor
  const position = current ? ordered.findIndex(block => block.id === current.id) : -1
  const titleError = fieldDiagnostic(selectedErrors, 'title') ?? ((current?.data.title.trim().length ?? 0) > 80 ? 'Use at most 80 characters.' : undefined)
  const limitReached = ordered.length >= MAX_BLOCKS

  const closeSheet = () => setSheet(null)

  return (
    <section className="wf-mobile-chain" data-settings-open={sheet === 'settings'} aria-label="Workflow steps">
      <div className="wf-mobile-scroll">
      <ol className="wf-mobile-steps" aria-label="Execution order">
        {ordered.map((block, index) => {
          const invalid = editor.displayNodes.some(node => node.id === block.id && node.data.invalid)
          const title = block.data.title || block.data.operation?.title || 'Untitled step'
          return (
            <li key={block.id}>
              <button type="button" className="wf-mobile-step" data-operation={block.data.operation?.code}
                aria-label={`Edit ${title}, step ${index + 1}${invalid ? ", needs attention" : ""}`}
                aria-pressed={current?.id === block.id} aria-haspopup="dialog"
                data-invalid={invalid || undefined}
                onClick={() => { editor.selectBlock(block.id); setSheet('settings') }}>
                <OperationIcon code={block.data.operation?.code} />
                <span className="wf-mobile-step-text">
                  <strong>{title}</strong>
                  <small>{block.data.operation?.title ?? 'Operation'} · Step {index + 1}</small>
                  {invalid && <small className="wf-mobile-step-error">Needs attention</small>}
                </span>
                <ChevronRight className="wf-mobile-chevron" size={18} aria-hidden="true" />
              </button>
              {index < ordered.length - 1 && <span className="wf-mobile-connector" aria-hidden="true"><span /></span>}
            </li>
          )
        })}
      </ol>
      {ordered.length === 0 && <div className="wf-mobile-empty">
        <span className="wf-mobile-icon"><Workflow size={24} aria-hidden="true" /></span>
        <h2>Start your workflow</h2>
        <p>Add the first operation to build your processing chain.</p>
      </div>}
      </div>
      <div className="wf-mobile-footer">
        <span className="muted" aria-live="polite">{ordered.length} / {MAX_BLOCKS} nodes</span>
        <Button ref={addButton} variant="outlined" disabled={saving || limitReached} startIcon={<Plus size={18} />}
          aria-haspopup="dialog" onClick={() => setSheet('catalog')}>Add node</Button>
      </div>

      <AdaptivePanel open={sheet !== null && (sheet === 'catalog' || !!current)} onClose={closeSheet} labelledBy={titleId + '-text'}>
        <DialogTitle id={titleId} aria-labelledby={titleId + '-text'} className="wf-mobile-sheet-title">
          <span id={titleId + '-text'} className={sheet === 'settings' ? 'wf-sr' : undefined}>{sheet === 'catalog' ? `Add node · ${kind}` : `${current?.data.operation?.title ?? 'Node'} settings`}</span>
          {sheet === 'settings' && <><OperationIcon code={current?.data.operation?.code} /><span className="wf-sheet-operation-name">{current?.data.operation?.title ?? 'Node'}</span></>}
          <IconButton aria-label={sheet === 'catalog' ? 'Close catalog' : 'Close settings'} onClick={closeSheet}><X size={20} /></IconButton>
        </DialogTitle>
        {sheet === 'catalog' ? (
          <DialogContent className="wf-mobile-sheet wf-mobile-catalog">
            {catalogInDisplayOrder(visibleOperations).map(operation => {
              return <Button key={operation.id} variant="outlined" fullWidth disabled={saving || limitReached}
                aria-label={`Add ${operation.title} block`}
                onClick={() => { editor.addBlock(operation); setSheet('settings') }}>
                <OperationIcon code={operation.code} />
                <span className="wf-catalog-item-name">{operation.title}</span><ChevronRight size={18} aria-hidden="true" />
              </Button>
            })}
            {visibleOperations.length === 0 && <p className="muted">No {kind} operations are available.</p>}
          </DialogContent>
        ) : current && <>
          <DialogContent className="wf-mobile-sheet">
            <div className="wf-mobile-position">
              <span className="muted">Step {position + 1} of {ordered.length}</span>
              <IconButton aria-label="Move up" disabled={saving || position <= 0} onClick={() => editor.moveBlock(current.id, -1)}><ArrowUp size={20} /></IconButton>
              <IconButton aria-label="Move down" disabled={saving || position < 0 || position >= ordered.length - 1}
                onClick={() => editor.moveBlock(current.id, 1)}><ArrowDown size={20} /></IconButton>
            </div>
            <Field id={`${titleId}-name`} label="Display name" error={titleError}>
              <input id={`${titleId}-name`} aria-invalid={Boolean(titleError)} aria-describedby={titleError ? `${titleId}-name-error` : undefined} disabled={saving} value={current.data.title}
                onChange={event => editor.changeBlockTitle(current.id, event.target.value)} />
            </Field>
            <BlockParameters node={current} errors={selectedErrors} disabled={saving}
              update={(key, value) => editor.changeParameter(current.id, key, value)} />
          </DialogContent>
          <DialogActions className="wf-mobile-sheet-actions">
            <Button color="error" startIcon={<Trash2 size={18} />} disabled={saving} onClick={() => {
              editor.removeBlock(current.id)
              closeSheet()
              requestAnimationFrame(() => addButton.current?.focus())
            }}>Delete node</Button>
            <Button variant="contained" onClick={closeSheet}>Done</Button>
          </DialogActions>
        </>}
      </AdaptivePanel>
    </section>
  )
}
