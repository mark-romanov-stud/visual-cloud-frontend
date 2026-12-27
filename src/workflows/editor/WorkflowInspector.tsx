import { Button } from '@mui/material'
import type { Edge } from '@xyflow/react'
import type { Block, Diagnostic } from '../graph'
import { BlockParameters, Field } from './BlockParameters'
import { fieldDiagnostic } from './diagnostics'

interface InspectorProps {
  current?: Block
  selectedEdge?: Edge
  selectedErrors: Diagnostic[]
  ordered: Block[]
  saving: boolean
  changeBlockTitle: (id: string, title: string) => void
  changeParameter: (id: string, key: string, value: unknown) => void
  removeBlock: (id: string) => void
  moveBlock: (id: string, direction: -1 | 1) => void
}

export function WorkflowInspector({ current, selectedEdge, selectedErrors, ordered, saving, changeBlockTitle, changeParameter, removeBlock, moveBlock }: InspectorProps) {
  return (
    <aside className="panel wf-inspector" aria-label="Block settings">
      {current ? (
        <>
          <h2>{current.data.title || 'Block settings'}</h2>
          <small className="muted wf-caption">Operation · {current.data.operation?.title ?? 'Unavailable'}</small>
          <Field label="Display name" error={fieldDiagnostic(selectedErrors, 'title')}>
            <input
              disabled={saving}
              value={current.data.title}
              aria-invalid={Boolean(fieldDiagnostic(selectedErrors, 'title'))}
              onChange={(event) => changeBlockTitle(current.id, event.target.value)}
            />
          </Field>
          <BlockParameters
            node={current}
            errors={selectedErrors}
            disabled={saving}
            update={(key, value) => changeParameter(current.id, key, value)}
          />
          <div className="wf-inspector-actions">
            <Button size="small" variant="outlined" disabled={saving || ordered[0]?.id === current.id}
              onClick={() => moveBlock(current.id, -1)}>Move earlier</Button>
            <Button size="small" variant="outlined" disabled={saving || ordered.at(-1)?.id === current.id}
              onClick={() => moveBlock(current.id, 1)}>Move later</Button>
            <Button size="small" variant="outlined" disabled={saving} onClick={() => removeBlock(current.id)}>Delete block</Button>
          </div>
        </>
      ) : selectedEdge ? (
        <>
          <h2>Connection</h2>
          <p className="muted">Connections follow the step order. Move or delete a block to change the chain.</p>
        </>
      ) : (
        <>
          <h2>Block settings</h2>
          <p className="muted">Select a block to configure its operation.</p>
        </>
      )}
    </aside>
  )
}
