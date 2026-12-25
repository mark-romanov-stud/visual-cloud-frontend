import { Button } from '@mui/material'
import { Workflow } from 'lucide-react'
import type { InputKind } from '../../contracts/capabilities'
import type { Operation } from '../api'
import { Field } from './BlockParameters'
import { operationIcons } from './OperationBlock'
import type { SavedVersionSummary } from './types'

interface PaletteProps {
  kind: InputKind
  imageEnabled: boolean
  nodeCount: number
  latest: SavedVersionSummary | null
  saving: boolean
  visibleOperations: Operation[]
  changeKind: (next: InputKind) => void
  addBlock: (operation: Operation) => void
}

export function OperationPalette({ kind, imageEnabled, nodeCount, latest, saving, visibleOperations, changeKind, addBlock }: PaletteProps) {
  return (
    <aside className="panel wf-palette" aria-label="Operations">
      <h2>Operations</h2>
      {imageEnabled && <Field label="Input kind">
        <select value={kind} disabled={saving || nodeCount > 0 || !!latest} onChange={(event) => changeKind(event.target.value === 'IMAGE' ? 'IMAGE' : 'CSV')}>
          <option value="CSV">CSV</option><option value="IMAGE">IMAGE</option>
        </select>
      </Field>}
      <small className="muted wf-caption">{kind === 'CSV' ? 'CSV core' : 'Image operations'}</small>
      {visibleOperations.map((operation) => {
        const Icon = operationIcons.get(operation.code) ?? Workflow
        return (
          <Button key={operation.id} size="small" variant="outlined" disabled={saving || nodeCount >= 30}
            onClick={() => addBlock(operation)} aria-label={`Add ${operation.title} block`}
            startIcon={<Icon size={16} aria-hidden="true" />}>
            {operation.title}
          </Button>
        )
      })}
      {visibleOperations.length === 0 && <p className="muted">No {kind} operations are available.</p>}
    </aside>

  )
}
