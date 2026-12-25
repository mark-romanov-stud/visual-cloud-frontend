import { Button } from '@mui/material'
import type { Connection, Edge } from '@xyflow/react'
import type { Block, Diagnostic } from '../graph'
import { BlockParameters, Field } from './BlockParameters'
import { fieldDiagnostic } from './diagnostics'

interface InspectorProps {
  current?: Block
  selectedEdge?: Edge
  selectedErrors: Diagnostic[]
  outgoing?: Edge
  chosenTarget: string
  nodes: Block[]
  saving: boolean
  changeBlockTitle: (id: string, title: string) => void
  changeParameter: (id: string, key: string, value: unknown) => void
  selectTarget: (target: string) => void
  connect: (connection: Pick<Connection, 'source' | 'target'>) => void
  removeBlock: (id: string) => void
  removeConnection: (id: string) => void
}

export function WorkflowInspector({ current, selectedEdge, selectedErrors, outgoing, chosenTarget, nodes, saving, changeBlockTitle, changeParameter, selectTarget, connect, removeBlock, removeConnection }: InspectorProps) {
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
            {outgoing ? (
              <Button size="small" variant="outlined" disabled={saving} onClick={() => removeConnection(outgoing.id)}>
                Remove connection
              </Button>
            ) : nodes.length > 1 && (
              <div className="wf-connect">
                <Field label="Connect to">
                  <select value={chosenTarget} onChange={(event) => selectTarget(event.target.value)} disabled={saving}>
                    <option value="">Select block</option>
                    {nodes.filter((node) => node.id !== current.id).map((node) => (
                      <option key={node.id} value={node.id}>{node.data.title || 'Unnamed block'}</option>
                    ))}
                  </select>
                </Field>
                <Button size="small" variant="outlined" disabled={!chosenTarget || saving}
                  onClick={() => connect({ source: current.id, target: chosenTarget })}>Connect</Button>
              </div>
            )}
            <Button size="small" variant="outlined" disabled={saving} onClick={() => removeBlock(current.id)}>Delete block</Button>
          </div>
        </>
      ) : selectedEdge ? (
        <>
          <h2>Connection</h2>
          <Button size="small" variant="outlined" disabled={saving}
            onClick={() => removeConnection(selectedEdge.id)}>Remove connection</Button>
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
