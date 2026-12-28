import { api, isMock, items as array, record as object } from '../api'

import { decodeCardSummary, decodePin, workflowListSearch } from './library-model'
import type { InputKind } from '../contracts/capabilities'
import type { CursorPage } from '../contracts/http'
import type { MockWorkflowCommand, MockWorkflowPayload } from '../contracts/proposed'
import type {
  GraphRequest, GraphResponse, OperationResponse, SaveWorkflowResponse, WorkflowListItem,
  WorkflowResponse, WorkflowVersionResponse, WorkflowCard, WorkflowListQuery,
  WorkflowPinResult, WorkflowMetadata, CopyWorkflowRequest,
} from '../contracts/workflows'

type Dictionary = Record<string, unknown>

function text(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error('Invalid workflow response.')
  return value
}

function number(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Invalid workflow response.')
  return value
}

function positiveInteger(value: unknown): number {
  const result = number(value)
  if (!Number.isSafeInteger(result) || result < 1) throw new Error('Invalid workflow version.')
  return result
}

function nullable<T>(value: unknown, decode: (input: unknown) => T): T | null {
  return value === null ? null : decode(value)
}

function page<T>(value: unknown, decode: (input: unknown) => T): CursorPage<T> {
  const data = object(value)
  return {
    items: array(data.items, decode),
    next_cursor: nullable(data.next_cursor, text),
  }
}

// The decoder keeps unrecognized operation kinds as text for existing callers.
type DecodedOperation = Omit<OperationResponse, 'input_kind' | 'output_kind' | 'parameter_contract'> & {
  input_kind: string
  output_kind: string
  parameter_contract: Dictionary
}

export function decodeOperation(value: unknown): DecodedOperation {
  const data = object(value)
  if (typeof data.description !== 'string') throw new Error('Invalid operation description.')
  return {
    id: text(data.id),
    code: text(data.code),
    title: text(data.title),
    description: data.description,
    version: positiveInteger(data.version),
    input_kind: text(data.input_kind),
    output_kind: text(data.output_kind),
    parameter_contract: object(data.parameter_contract),
  }
}

export type Operation = ReturnType<typeof decodeOperation>

function decodeVersionSummary(value: unknown) {
  const data = object(value)
  return {
    id: text(data.id),
    version: positiveInteger(data.version),
    created_at: text(data.created_at),
  }
}

function decodeWorkflowBase(value: unknown): WorkflowResponse {
  const data = object(value)
  const pin = decodePin(data)
  return {
    id: text(data.id),
    name: text(data.name),
    created_at: text(data.created_at),
    archived_at: nullable(data.archived_at, text),
    ...(pin !== undefined ? { is_pinned: pin } : {}),
  }
}

function decodeWorkflow(value: unknown): WorkflowListItem {
  const data = object(value)
  return {
    ...decodeWorkflowBase(data),
    latest_version: nullable(data.latest_version, decodeVersionSummary),
  }
}

function decodeWorkflowCard(value: unknown): WorkflowCard {
  const data = object(value)
  const workflow = decodeWorkflow(data)
  const summary = decodeCardSummary(data)
  if (summary && workflow.latest_version === null &&
      (summary.input_kind !== null || summary.node_count !== 0)) throw new Error('Invalid empty workflow summary.')
  return { ...workflow, ...(summary ? { summary } : {}) }
}

export type Workflow = ReturnType<typeof decodeWorkflow>

function decodeVersionBase(value: unknown): WorkflowVersionResponse {
  const data = object(value)
  return {
    ...decodeVersionSummary(data),
    workflow_id: text(data.workflow_id),
    published_at: text(data.published_at),
  }
}

function decodeCanonicalNode(value: unknown): Omit<GraphResponse['nodes'][number], 'parameters'> & { parameters: Dictionary } {
  const data = object(value)
  return {
    id: text(data.id),
    operation_version_id: text(data.operation_version_id),
    title: text(data.title),
    parameters: object(data.parameters),
    position_x: number(data.position_x),
    position_y: number(data.position_y),
  }
}

function decodeCanonicalEdge(value: unknown): GraphResponse['edges'][number] {
  const data = object(value)
  return {
    source_node_id: text(data.source_node_id),
    target_node_id: text(data.target_node_id),
  }
}

export function decodeCanonicalGraph(value: unknown) {
  const data = object(value)
  const nodes = array(data.nodes, decodeCanonicalNode)
  const edges = array(data.edges, decodeCanonicalEdge)
  const ids = new Set(nodes.map((node) => node.id))
  if (ids.size !== nodes.length || edges.some((edge) =>
    !ids.has(edge.source_node_id) || !ids.has(edge.target_node_id),
  )) {
    throw new Error('Invalid workflow graph.')
  }
  return { nodes, edges }
}

export type CanonicalGraph = ReturnType<typeof decodeCanonicalGraph>

function decodeWorkflowVersion(value: unknown) {
  const data = object(value)
  return {
    ...decodeVersionBase(data),
    graph: decodeCanonicalGraph(data.graph),
    operations: array(data.operations, decodeOperation),
  }
}

export type WorkflowVersion = ReturnType<typeof decodeWorkflowVersion>

function decodeNodeIdMapEntry(value: unknown): SaveWorkflowResponse['node_id_map'][number] {
  const data = object(value)
  return { client_id: text(data.client_id), node_id: text(data.node_id) }
}

function decodeSave(value: unknown) {
  const data = object(value)
  return {
    workflow: decodeWorkflowBase(data.workflow),
    version: decodeVersionBase(data.version),
    graph: decodeCanonicalGraph(data.graph),
    node_id_map: array(data.node_id_map, decodeNodeIdMapEntry),
  }
}

function decodeSaveLookup(value: unknown) {
  const data = object(value)
  if (data.state !== 'SUCCEEDED') throw new Error('Invalid save status.')
  return decodeSave(data.result)
}

export type SaveResponse = ReturnType<typeof decodeSave>

export interface GraphPayload extends Omit<GraphRequest, 'nodes'> {
  nodes: (Omit<GraphRequest['nodes'][number], 'parameters'> & { parameters: Dictionary })[]
}

export function listWorkflows(query: WorkflowListQuery, signal: AbortSignal) {
  return api.request('workflows', `/workflows${workflowListSearch(query)}`, (value) => page(value, decodeWorkflowCard), { signal })
}

export function updateMockWorkflow(id: string, command: MockWorkflowCommand, payload: MockWorkflowPayload) {
  if (!isMock) throw new Error('Workflow management is available in local demo mode.')
  return api.request('workflows', `/mock/workflows/${encodeURIComponent(id)}/${command}`, decodeWorkflow, api.json(payload))
}

export function getWorkflow(id: string, signal?: AbortSignal) {
  return api.request('workflows', `/workflows/${encodeURIComponent(id)}`, decodeWorkflow, { signal })
}

export function getWorkflowVersion(id: string, signal?: AbortSignal) {
  return api.request('workflows', `/workflow-versions/${encodeURIComponent(id)}`, decodeWorkflowVersion, { signal })
}

export async function getOperations(signal: AbortSignal, kind: InputKind = 'CSV') {
  const result = await api.request(
    'workflows', kind === 'CSV' ? '/operations' : `/operations?input_kind=${kind}`, (value) => page(value, decodeOperation), { signal },
  )
  return result.items
}

export function saveWorkflow(path: string, payload: object, signal: AbortSignal) {
  return api.request('workflows', path, decodeSave, { ...api.json(payload), signal })
}

export function lookupSave(key: string, signal: AbortSignal) {
  return api.request('workflows', `/workflow-saves/${encodeURIComponent(key)}`, decodeSaveLookup, { signal })
}

export function launchPath(workflowId: string, versionId: string): string {
  return `/workflows/${encodeURIComponent(workflowId)}/versions/${encodeURIComponent(versionId)}/launch`
}

/** Derive input kind from the root block of the published sequential graph. */
export function workflowInputKind(version: WorkflowVersion): InputKind | null {
  const incoming = new Set(version.graph.edges.map(edge => edge.target_node_id));
  const roots = version.graph.nodes.filter(node => !incoming.has(node.id));
  if (roots.length !== 1) return null;
  const kind = version.operations.find(operation => operation.id === roots[0].operation_version_id)?.input_kind;
  return kind === 'CSV' || kind === 'IMAGE' ? kind : null;
}

export function setWorkflowPin(id: string, pinned: boolean, signal: AbortSignal) {
  if (isMock) throw new Error('Connected workflow pins are unavailable in demo mode.')
  return api.request('workflows', '/workflows/' + encodeURIComponent(id) + '/pin', (value): WorkflowPinResult => {
    const data = object(value)
    const actual = decodePin(data)
    if (text(data.id) !== id || actual === undefined) throw new Error('Invalid workflow pin response.')
    return { id, is_pinned: actual }
  }, { ...api.json({ is_pinned: pinned }), signal })
}

export function manageWorkflow(id: string, action: 'rename' | 'archive' | 'restore',
  name: string, signal: AbortSignal) {
  if (isMock) throw new Error('Connected workflow management is unavailable in demo mode.')
  return api.request('workflows', '/workflows/' + encodeURIComponent(id) + '/' + action, (value): WorkflowMetadata => {
    const metadata = decodeWorkflowBase(value)
    if (metadata.id !== id || metadata.is_pinned === undefined ||
        (action === 'archive' && (metadata.archived_at === null || metadata.is_pinned)) ||
        (action === 'restore' && (metadata.archived_at !== null || metadata.is_pinned))) {
      throw new Error('Invalid workflow metadata response.')
    }
    return { ...metadata, is_pinned: metadata.is_pinned }
  }, { ...api.json(action === 'rename' ? { name: name.trim() } : {}), signal })
}

export function copyWorkflow(body: CopyWorkflowRequest, signal: AbortSignal) {
  if (isMock) throw new Error('Connected workflow copies are unavailable in demo mode.')
  return saveWorkflow('/workflows', body, signal)
}
