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

const RESIZE_CLEARANCE = 8

function intersects(a: DOMRect, b: DOMRect) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

/** Correct only an obstructed view after a real canvas resize. The fixed
 * editor controls are overlays, not part of React Flow's viewport bounds. */
function recoverObstructedViewport(flow: ReactFlowInstance<Block, Edge>, canvas: HTMLDivElement) {
  const editor = canvas.closest('.wf-editor-full')
  if (!editor) return
  const area = canvas.getBoundingClientRect()
  const overlays = [...editor.querySelectorAll<HTMLElement>('.wf-editor-toolbar > *, .wf-canvas-add, .wf-zoom-controls')]
    .flatMap(element => {
      const style = getComputedStyle(element)
      const bounds = element.getBoundingClientRect()
      return style.pointerEvents === 'none' || style.visibility !== 'visible' || !intersects(bounds, area)
        ? [] : [{ bounds, top: element.closest('.wf-editor-toolbar') !== null }]
    })
  const nodes = [...canvas.querySelectorAll<HTMLElement>('[data-node-settings]')]
    .map(element => element.getBoundingClientRect())
    .filter(bounds => bounds.width > 0 && bounds.height > 0 && intersects(bounds, area))
  const obstructed = nodes.filter(node => overlays.some(({ bounds }) => intersects(node, bounds)))
  if (!obstructed.length) return

  // Reserve the measured toolbar and bottom controls, including their touch
  // sizes. Keep both scale and horizontal pan when a vertical shift suffices.
  const top = Math.max(area.top, ...overlays.filter(overlay => overlay.top).map(overlay => overlay.bounds.bottom))
    + RESIZE_CLEARANCE
  const bottom = Math.min(area.bottom, ...overlays.filter(overlay => !overlay.top).map(overlay => overlay.bounds.top))
    - RESIZE_CLEARANCE
  const height = bottom - top
  if (height <= 0) return
  const viewport = flow.getViewport()
  const nodeTop = Math.min(...nodes.map(node => node.top))
  const nodeBottom = Math.max(...nodes.map(node => node.bottom))
  if (nodeBottom - nodeTop <= height) {
    const shift = Math.max(top - nodeTop, Math.min(0, bottom - nodeBottom))
    void flow.setViewport({ ...viewport, y: viewport.y + shift })
    return
  }

  // If the visible portion is taller than the free band, reduce zoom just
  // enough to fit that portion. Preserve the obstructed node as the anchor;
  // a very large graph may still exceed the minimum permitted zoom.
  const zoom = Math.max(0.25, viewport.zoom * height / (nodeBottom - nodeTop))
  const anchor = obstructed[0]
  const focusX = (anchor.left + anchor.right) / 2 - area.left
  const focusY = (nodeBottom - nodeTop) * zoom / viewport.zoom <= height
    ? (nodeTop + nodeBottom) / 2 : (anchor.top + anchor.bottom) / 2
  void flow.setViewport({ zoom,
    x: Math.max(RESIZE_CLEARANCE, Math.min(area.width - RESIZE_CLEARANCE, focusX))
      - (focusX - viewport.x) * zoom / viewport.zoom,
    y: (top + bottom) / 2 - area.top - (focusY - area.top - viewport.y) * zoom / viewport.zoom })
}

function useCanvasResizeRecovery(flow: ReactFlowInstance<Block, Edge>, canvasRef: RefObject<HTMLDivElement | null>, initialized: boolean) {
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !initialized) return
    let width = canvas.clientWidth
    let height = canvas.clientHeight
    let frame = 0
    // The full-screen editor follows the window. React Flow already measures
    // its own surface, so avoid installing a competing ResizeObserver.
    const resize = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          const nextWidth = canvas.clientWidth
          const nextHeight = canvas.clientHeight
          if (nextWidth === width && nextHeight === height) return
          width = nextWidth
          height = nextHeight
          recoverObstructedViewport(flow, canvas)
        })
      })
    }
    window.addEventListener('resize', resize)
    return () => { window.removeEventListener('resize', resize); cancelAnimationFrame(frame) }
  }, [flow, canvasRef, initialized])
}

function CanvasZoomControls({ nodeCount, canvasRef }: { nodeCount: number; canvasRef: RefObject<HTMLDivElement | null> }) {
  const flow = useReactFlow<Block, Edge>()
  const { zoom } = useViewport()
  const initialized = useNodesInitialized()
  useCanvasResizeRecovery(flow, canvasRef, initialized)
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
