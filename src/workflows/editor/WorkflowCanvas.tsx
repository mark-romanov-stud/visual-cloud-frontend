import { useEffect, useRef, type RefObject } from 'react'
import { Background, MarkerType, ReactFlow, useNodesInitialized, useReactFlow, useViewport, type Connection, type Edge, type OnEdgesChange, type OnNodesChange, type ReactFlowInstance } from '@xyflow/react'
import { Maximize, Minus, Plus } from 'lucide-react'
import { Panel } from '../../shared/ui'
import { useThemeMode } from '../../shared/ui/theme-mode'
import type { Block } from '../graph'
import { nodeTypes } from './OperationBlock'

/** Fit visual bounds without modifying persisted graph positions. Compact chains
 * sit in the upper canvas so the anchored settings panel has room below. */
function fitCanvas(flow: ReactFlowInstance<Block, Edge>, canvas: HTMLDivElement | null) {
  const nodes = flow.getNodes()
  if (!nodes.length || !canvas?.clientWidth || !canvas.clientHeight) return
  const { clientWidth: width, clientHeight: height } = canvas
  const bounds = flow.getNodesBounds(nodes)
  const zoom = Math.max(0.25, Math.min(1, (width - 36) / Math.max(1, bounds.width), (height - 160) / Math.max(1, bounds.height)))
  const scaledHeight = bounds.height * zoom
  const centerY = Math.min(height / 2, Math.max(100 + scaledHeight / 2, height * 0.315))
  void flow.setViewport({ zoom, x: width / 2 - (bounds.x + bounds.width / 2) * zoom,
    y: centerY - (bounds.y + bounds.height / 2) * zoom })
}

function CanvasZoomControls({ nodeCount, canvasRef }: { nodeCount: number; canvasRef: RefObject<HTMLDivElement | null> }) {
  const flow = useReactFlow<Block, Edge>()
  const { zoom } = useViewport()
  const initialized = useNodesInitialized()
  const previousCount = useRef(0)
  useEffect(() => {
    if (!nodeCount) { previousCount.current = 0; return }
    if (!initialized) return
    if (nodeCount <= previousCount.current) { previousCount.current = nodeCount; return }
    let frame = 0
    let attempts = 0
    const fit = () => {
      if (flow.getNodes().length !== nodeCount && ++attempts < 8) { frame = requestAnimationFrame(fit); return }
      previousCount.current = nodeCount
      fitCanvas(flow, canvasRef.current)
    }
    frame = requestAnimationFrame(fit)
    return () => cancelAnimationFrame(frame)
  }, [flow, canvasRef, initialized, nodeCount])
  return <div className="wf-zoom-controls nodrag nopan" aria-label="Canvas view" role="group">
    <button type="button" title="Zoom out" aria-label="Zoom out" disabled={zoom <= 0.25} onClick={() => void flow.zoomOut()}><Minus size={16} aria-hidden="true" /></button>
    <button type="button" title="Reset zoom to actual size" aria-label="Reset zoom to actual size" onClick={() => void flow.zoomTo(1)}>{Math.round(zoom * 100)}%</button>
    <button type="button" title="Zoom in" aria-label="Zoom in" disabled={zoom >= 2} onClick={() => void flow.zoomIn()}><Plus size={16} aria-hidden="true" /></button>
    <button type="button" title="Fit view" aria-label="Fit view" onClick={() => fitCanvas(flow, canvasRef.current)}><Maximize size={16} aria-hidden="true" /></button>
  </div>
}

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
  const canvas = useRef<HTMLDivElement>(null)
  return <Panel as="section" className="wf-canvas wf-canvas-full" aria-label="Workflow graph">
    <ReactFlow<Block, Edge>
      nodes={displayNodes}
      edges={displayEdges}
      nodeTypes={nodeTypes}
      ref={canvas}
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
      maxZoom={2}
      defaultEdgeOptions={{ markerEnd: { type: MarkerType.Arrow, width: 15, height: 15 }, style: { strokeWidth: 1.5 } }}
    >
      <Background gap={22} size={2} />
      <CanvasZoomControls canvasRef={canvas} nodeCount={nodeCount} />
    </ReactFlow>
    <span className="wf-canvas-count muted">{nodeCount} / 30 nodes</span>
  </Panel>
}
