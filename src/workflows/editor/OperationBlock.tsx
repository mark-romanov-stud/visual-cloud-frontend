import { Handle, Position, type NodeProps } from '@xyflow/react'
import { ArrowLeftRight, FileDown, Filter, Scan, ShieldCheck, Workflow } from 'lucide-react'
import type { Block } from '../graph'

export const operationIcons = new Map([
  ['validate', ShieldCheck],
  ['filter', Filter],
  ['transform', ArrowLeftRight],
  ['export', FileDown],
  ['resize', Scan],
])

function OperationBlock({ data, selected }: NodeProps<Block>) {
  const Icon = operationIcons.get(data.operation?.code ?? '') ?? Workflow
  return (
    <div className={`wf-block${selected ? ' wf-block-selected' : ''}${data.invalid ? ' wf-block-invalid' : ''}`}>
      <Handle type="target" position={Position.Left} />
      <div className="wf-block-title">
        <Icon size={16} aria-hidden="true" />
        <strong>{data.title || 'Unnamed block'}</strong>
      </div>
      <small className="muted">{data.operation?.title ?? 'Unavailable operation'} · {data.operation?.input_kind ?? 'Unknown input'}</small>
      {data.invalid && <span className="wf-block-status">Needs attention</span>}
      <Handle type="source" position={Position.Right} />
    </div>
  )
}

export const nodeTypes = { operation: OperationBlock }
