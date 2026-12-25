import { Panel } from '../../shared/ui'
import type { Block, Diagnostic } from '../graph'
import { Field } from './BlockParameters'
import { fieldDiagnostic } from './diagnostics'

interface DraftFieldsProps {
  nodes: Block[]
  workflowId?: string
  name: string
  saving: boolean
  errors: Diagnostic[]
  changeName: (name: string) => void
}

export function EditorDraftFields({ nodes, workflowId, name, saving, errors, changeName }: DraftFieldsProps) {
  return <>
    {nodes.length > 0 && (
      <Panel as="section" className="wf-state wf-graph-preview" aria-label="Workflow blocks">
        <ul>
          {nodes.map(({ id, data }) => (
            <li key={id}><strong>{data.title || 'Unnamed block'}</strong><small className="muted">{data.operation?.title ?? 'Unavailable operation'}</small></li>
          ))}
        </ul>
      </Panel>
    )}
    {workflowId === undefined && (
      <Field label="Workflow name" error={fieldDiagnostic(errors, 'name')}>
        <input value={name} disabled={saving} onChange={(event) => changeName(event.target.value)} placeholder="e.g. Order preparation" aria-invalid={errors.some((item) => item.path === 'name')} />
      </Field>
    )}
  </>
}
