import type { GraphPayload } from '../api'

export type SaveContent = { name: string; graph: GraphPayload } | { base_version_id: string; graph: GraphPayload }
export interface SaveIntent {
  key: string
  workflowId: string | null
  content: SaveContent
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function nonempty(value: unknown): value is string { return typeof value === 'string' && value.trim().length > 0 }
function finite(value: unknown): value is number { return typeof value === 'number' && Number.isFinite(value) }

/** Reject corrupt receipts rather than treating ambiguity as an empty journal. */
export function decodeSaveIntent(value: unknown): SaveIntent | null {
  if (!object(value) || !nonempty(value.key) || !(value.workflowId === null || nonempty(value.workflowId)) || !object(value.content)) return null
  const content = value.content
  if (value.workflowId === null ? !nonempty(content.name) : !nonempty(content.base_version_id)) return null
  const graph = content.graph
  if (!object(graph) || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) return null
  if (graph.nodes.length < 1 || graph.nodes.length > 30 || graph.edges.length !== graph.nodes.length - 1) return null
  if (!graph.nodes.every(node => object(node) && nonempty(node.client_id) && nonempty(node.operation_version_id)
    && nonempty(node.title) && finite(node.position_x) && finite(node.position_y) && object(node.parameters))) return null
  if (!graph.edges.every(edge => object(edge) && nonempty(edge.source_client_id) && nonempty(edge.target_client_id))) return null
  return value as unknown as SaveIntent
}
