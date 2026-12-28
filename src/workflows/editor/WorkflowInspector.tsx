import type { Block, Diagnostic } from '../graph'
import { BlockParameters, Field } from './BlockParameters'
import { fieldDiagnostic } from './diagnostics'

interface InspectorProps {
  current?: Block
  selectedErrors: Diagnostic[]
  saving: boolean
  changeBlockTitle: (id: string, title: string) => void
  changeParameter: (id: string, key: string, value: unknown) => void
}

export function WorkflowInspector({ current, selectedErrors, saving, changeBlockTitle, changeParameter }: InspectorProps) {
  const titleError = fieldDiagnostic(selectedErrors, 'title') ?? ((current?.data.title.trim().length ?? 0) > 80 ? 'Use at most 80 characters.' : undefined)
  return (
    <div className="wf-inspector wf-inspector-overlay">
      {current ? (
        <>
          <Field label="Display name" error={titleError}>
            <input
              disabled={saving}
              value={current.data.title}
              aria-invalid={Boolean(titleError)}
              onChange={(event) => changeBlockTitle(current.id, event.target.value)}
            />
          </Field>
          <BlockParameters
            node={current}
            errors={selectedErrors}
            disabled={saving}
            update={(key, value) => changeParameter(current.id, key, value)}
          />
        </>
      ) : (
        <>
          <h2>Block settings</h2>
          <p className="muted">Select a block to configure its operation.</p>
        </>
      )}
    </div>
  )
}
