import { useEffect, useRef } from 'react'
import { Background, Controls, ReactFlow, type Connection, type Edge, type OnEdgesChange, type OnNodesChange, type ReactFlowInstance } from '@xyflow/react'
import { Panel } from '../../shared/ui'
import { useThemeMode } from '../../shared/ui/theme-mode'
import type { Block } from '../graph'
import { nodeTypes } from './OperationBlock'

interface CanvasProps {
  nodeCount: number
  displayNodes: Block[]
  displayEdges: Edge[]
  changeNodes: OnNodesChange<Block>
  changeEdges: OnEdgesChange<Edge>
  connect: (connection: Pick<Connection, 'source' | 'target'>) => void
  openSettings: (id: string, anchor: HTMLElement) => void
  openCatalogAt: (top: number, left: number) => void
  clearSelection: () => void
  saving: boolean
}

export function WorkflowCanvas({ nodeCount, displayNodes, displayEdges, changeNodes, changeEdges, connect, openSettings, openCatalogAt, clearSelection, saving }: CanvasProps) {
  const { mode } = useThemeMode()
  const instance = useRef<ReactFlowInstance<Block, Edge> | null>(null)
  const previousCount = useRef(nodeCount)
  useEffect(() => {
    if (nodeCount <= previousCount.current) { previousCount.current = nodeCount; return }
    previousCount.current = nodeCount
    const frame = requestAnimationFrame(() => { void instance.current?.fitView({ padding: 0.22, maxZoom: 1 }) })
    return () => cancelAnimationFrame(frame)
  }, [nodeCount])
  return <Panel as="section" className="wf-canvas wf-canvas-full" aria-label="Workflow graph">
    <ReactFlow<Block, Edge>
      nodes={displayNodes}
      edges={displayEdges}
      nodeTypes={nodeTypes}
      onInit={flow => { instance.current = flow }}
      onNodesChange={changeNodes}
      onEdgesChange={changeEdges}
      onConnect={connect}
      onNodeClick={(event, node) => {
        const target = event.target instanceof Element ? event.target.closest<HTMLElement>('.react-flow__node') : null
        const anchor = target?.querySelector<HTMLElement>('[data-node-settings]')
        if (anchor) openSettings(node.id, anchor)
      }}
      onPaneClick={clearSelection}
      onPaneContextMenu={event => { event.preventDefault(); if (!saving) openCatalogAt(event.clientY, event.clientX) }}
      nodesDraggable={!saving}
      nodesConnectable={false}
      snapToGrid
      snapGrid={[8, 8]}
      className={mode === 'dark' ? 'dark' : undefined}
      minZoom={0.25}
      fitView
      fitViewOptions={{ padding: 0.22, maxZoom: 1 }}
    >
      <Background gap={22} size={1} />
      <Controls position="bottom-left" showInteractive={false} />
    </ReactFlow>
    <span className="wf-canvas-count muted">{nodeCount} / 30 blocks</span>
  </Panel>
}
