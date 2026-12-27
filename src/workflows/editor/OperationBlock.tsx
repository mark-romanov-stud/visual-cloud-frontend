import { Handle, Position, type NodeProps } from '@xyflow/react'
import { Workflow } from 'lucide-react'
import { operationIcons } from '../../shared/ui'
import type { Block } from '../graph'

function OperationBlock({ data, selected }: NodeProps<Block>) {
  const Icon = operationIcons.get(data.operation?.code ?? '') ?? Workflow
  return <div className={`wf-block${selected ? ' wf-block-selected' : ''}${data.invalid ? ' wf-block-invalid' : ''}`}>
    <Handle type="target" position={Position.Left} isConnectable={false} />
    <button type="button" data-node-settings className="wf-block-trigger" aria-label={`Configure ${data.title || 'Unnamed block'}`}>
      <span className="wf-block-symbol"><Icon size={20} aria-hidden="true" /></span>
      <strong>{data.title || 'Unnamed block'}</strong>
      <small className="muted">{data.operation?.title ?? 'Unavailable operation'}</small>
      {data.invalid && <span className="wf-block-status">Needs attention</span>}
    </button>
    <Handle type="source" position={Position.Right} isConnectable={false} />
  </div>
}

export const nodeTypes = { operation: OperationBlock }
