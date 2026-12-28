import type { Edge } from '@xyflow/react'
import type { InputKind } from '../../contracts/capabilities'
import type { Operation } from '../api'
import { defaultsFor, edgeId, supportsOperation, type Block } from '../graph.ts'
import type { SavedVersionSummary } from './types'

export const MAX_BLOCKS = 30

export interface DraftState {
  name: string
  kind: InputKind
  nodes: Block[]
  edges: Edge[]
  latest: SavedVersionSummary | null
  selected: string | null
}

/** Execution order comes exclusively from directed edges, not array order or x/y.
 * Return null for malformed/disconnected graphs rather than inventing a sequence. */
export function orderedBlocks(nodes: readonly Block[], edges: readonly Edge[]): Block[] | null {
  if (nodes.length === 0) return edges.length === 0 ? [] : null
  if (edges.length !== nodes.length - 1) return null
  const byId = new Map(nodes.map(node => [node.id, node]))
  if (byId.size !== nodes.length) return null
  const next = new Map<string, string>()
  const incoming = new Set<string>()
  for (const edge of edges) {
    if (!byId.has(edge.source) || !byId.has(edge.target) || next.has(edge.source) || incoming.has(edge.target)) return null
    next.set(edge.source, edge.target)
    incoming.add(edge.target)
  }
  const roots = nodes.filter(node => !incoming.has(node.id))
  if (roots.length !== 1) return null
  const result: Block[] = []
  const seen = new Set<string>()
  let current: Block | undefined = roots[0]
  while (current) {
    if (seen.has(current.id)) return null
    seen.add(current.id)
    result.push(current)
    const target = next.get(current.id)
    current = target === undefined ? undefined : byId.get(target)
  }
  return result.length === nodes.length ? result : null
}

function chainEdges(order: readonly Block[]): Edge[] {
  return order.slice(0, -1).map((node, i) => ({
    id: edgeId(node.id, order[i + 1].id),
    source: node.id, target: order[i + 1].id,
  }))
}

export function selectDraftBlock(draft: DraftState, id: string | null): DraftState {
  const selected = id && draft.nodes.some(node => node.id === id) ? id : null
  return {
    ...draft, selected,
    nodes: draft.nodes.map(node => node.selected === (node.id === selected) ? node : { ...node, selected: node.id === selected }),
    edges: selected ? draft.edges.map(edge => edge.selected ? { ...edge, selected: false } : edge) : draft.edges,
  }
}

function rechain(draft: DraftState, order: Block[], selected: string | null): DraftState {
  return selectDraftBlock({ ...draft, nodes: order, edges: chainEdges(order) }, selected)
}

export function newDraft(name: string, kind: InputKind): DraftState {
  return { name, kind, nodes: [], edges: [], latest: null, selected: null }
}

export function loadDraft(draft: DraftState, name: string, kind: InputKind, graph: { nodes: Block[]; edges: Edge[] }, latest: SavedVersionSummary | null): DraftState | null {
  const order = orderedBlocks(graph.nodes, graph.edges)
  if (!order) return null
  return selectDraftBlock({ ...draft, name, kind, nodes: order, edges: graph.edges, latest }, order[0]?.id ?? null)
}

/** Append exactly one supported operation after the current terminal block.
 * Existing positions and parameters are not changed. */
export function appendBlock(draft: DraftState, operation: Operation, id: string): DraftState {
  if (draft.nodes.length >= MAX_BLOCKS || !supportsOperation(operation) ||
      operation.input_kind !== draft.kind || draft.nodes.some(node => node.id === id)) return draft
  const order = orderedBlocks(draft.nodes, draft.edges)
  if (!order) return draft
  // Find an unused grid cell even after deleting or reordering existing nodes.
  let index = 0
  let position = { x: 30, y: 42 }
  while (order.some(node => Math.abs(node.position.x - position.x) < 160 && Math.abs(node.position.y - position.y) < 100)) {
    index += 1
    position = { x: 30 + (index % 5) * 184, y: 42 + Math.floor(index / 5) * 125 }
  }
  const block: Block = {
    id, type: 'operation',
    position,
    data: { operationId: operation.id, operation, title: operation.title, parameters: defaultsFor(operation) },
  }
  return rechain(draft, [...order, block], id)
}

/** Removing a middle block reconnects the adjacent predecessor/successor. */
export function removeDraftBlocks(draft: DraftState, ids: ReadonlySet<string>): DraftState {
  const order = orderedBlocks(draft.nodes, draft.edges)
  if (!order || !order.some(node => ids.has(node.id))) return draft
  const selectedIndex = order.findIndex(node => node.id === draft.selected)
  const remaining = order.filter(node => !ids.has(node.id))
  const selected = draft.selected && !ids.has(draft.selected) ? draft.selected :
    remaining[Math.min(selectedIndex < 0 ? 0 : selectedIndex, remaining.length - 1)]?.id ?? null
  return rechain(draft, remaining, selected)
}

/** Move the block by one position, rewriting edges and exchanging its two visual slots.
 * Other positions and all operation parameters stay unchanged. */
export function moveDraftBlock(draft: DraftState, id: string, direction: -1 | 1): DraftState {
  const order = orderedBlocks(draft.nodes, draft.edges)
  if (!order) return draft
  const index = order.findIndex(node => node.id === id)
  const target = index + direction
  if (index < 0 || target < 0 || target >= order.length) return draft
  const source = order[index], destination = order[target]
  order[index] = { ...destination, position: source.position }
  order[target] = { ...source, position: destination.position }
  return rechain(draft, order, id)
}

/** Use only after the user explicitly confirms removal of incompatible operations. */
export function replaceDraftFormat(draft: DraftState, kind: InputKind): DraftState {
  return kind === draft.kind ? draft : { ...draft, kind, nodes: [], edges: [], selected: null }
}
