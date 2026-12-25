import { Background, Controls, ReactFlow, type Connection, type Edge, type OnEdgesChange, type OnNodesChange } from '@xyflow/react'
import { Panel } from '../../shared/ui'
import type { Block } from '../graph'
import { nodeTypes } from './OperationBlock'

interface CanvasProps {
  nodeCount: number
  displayNodes: Block[]
  displayEdges: Edge[]
  changeNodes: OnNodesChange<Block>
  changeEdges: OnEdgesChange<Edge>
  connect: (connection: Pick<Connection, 'source' | 'target'>) => void
  selectBlock: (id: string) => void
  clearSelection: () => void
  saving: boolean
}

export function WorkflowCanvas({ nodeCount, displayNodes, displayEdges, changeNodes, changeEdges, connect, selectBlock, clearSelection, saving }: CanvasProps) {
  return (
    <Panel as="section" className="wf-canvas" aria-label="Workflow graph">
      <div className="wf-canvas-header">
        <span>Sequential workflow</span>
        <span className="wf-version">{nodeCount} / 30 blocks</span>
      </div>
      <ReactFlow<Block, Edge>
        nodes={displayNodes}
        edges={displayEdges}
        nodeTypes={nodeTypes}
        onNodesChange={changeNodes}
        onEdgesChange={changeEdges}
        onConnect={connect}
        onNodeClick={(_, node) => selectBlock(node.id)}
        onEdgeClick={clearSelection}
        onPaneClick={clearSelection}
        nodesDraggable={!saving}
        nodesConnectable={!saving}
        snapToGrid
        snapGrid={[8, 8]}
        className="dark"
        minZoom={0.25}
        fitView
        fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
      >
        <Background gap={24} size={1} />
        <Controls position="bottom-left" showInteractive={false} />
      </ReactFlow>
      {nodeCount === 0 && <p className="wf-canvas-empty muted">Add an operation to start your workflow.</p>}
      <div className="wf-canvas-note muted">Choose the input file when you prepare a run.</div>
    </Panel>

  )
}
