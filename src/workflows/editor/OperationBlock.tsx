import { Handle, Position, type NodeProps } from '@xyflow/react'
import { OperationIcon } from '../../shared/ui'
import type { Block } from '../graph'

function OperationBlock({ data, selected }: NodeProps<Block>) {
  return <div className={`wf-block${selected ? ' wf-block-selected' : ''}${data.invalid ? ' wf-block-invalid' : ''}`} data-operation={data.operation?.code}>
    <Handle type="target" position={Position.Left} isConnectable={false} />
    <button type="button" data-node-settings className="wf-block-trigger" aria-label={`Configure ${data.title || 'Unnamed block'}`}>
      <OperationIcon code={data.operation?.code} />
      <strong>{data.title || 'Unnamed block'}</strong>
      <small className="wf-sr">{data.operation?.title ?? 'Unavailable operation'}</small>
      {data.invalid && <span className="wf-block-status">Needs attention</span>}
    </button>
    <Handle type="source" position={Position.Right} isConnectable={false} />
  </div>
}

export const nodeTypes = { operation: OperationBlock }
