import type { Edge, Node } from '@xyflow/react'
import type { CanonicalGraph, GraphPayload, Operation } from './api'

export type Block = Node<{
  title: string
  operationId: string
  parameters: Record<string, unknown>
  operation?: Operation
  invalid?: boolean
}, 'operation'>

export interface Diagnostic {
  path: string
  code: string
  message: string
  node_client_id?: string
  edge?: {
    source_client_id: string
    target_client_id: string
  }
}

export function defaultsFor(operation: Operation): Record<string, unknown> {
  if (operation.input_kind === 'IMAGE') {
    if (operation.code === 'resize') return { max_width: 800, max_height: 600 }
    if (operation.code === 'export') return { format: 'JPEG', quality: 85 }
    return {}
  }
  switch (operation.code) {
    case 'validate': return { required_columns: ['price'] }
    case 'filter': return { column: 'price', operator: 'GT', value: 10 }
    case 'transform': return { source: 'price', target: 'amount' }
    case 'export': return { delimiter: ',' }
    default: return {}
  }
}

export function supportsOperation(operation: Operation): boolean {
  if (operation.version !== 1 || operation.input_kind !== operation.output_kind) return false
  return operation.input_kind === 'CSV'
    ? ['validate', 'filter', 'transform', 'export'].includes(operation.code)
    : operation.input_kind === 'IMAGE' && ['resize', 'export'].includes(operation.code)
}

export function fromCanonical(graph: CanonicalGraph, operations: Map<string, Operation>) {
  const nodes = graph.nodes.map<Block>((node) => ({
    id: node.id,
    type: 'operation',
    position: { x: node.position_x, y: node.position_y },
    data: {
      title: node.title,
      operationId: node.operation_version_id,
      operation: operations.get(node.operation_version_id),
      parameters: node.parameters,
    },
  }))
  const edges = graph.edges.map<Edge>((edge) => ({
    id: edgeId(edge.source_node_id, edge.target_node_id),
    source: edge.source_node_id,
    target: edge.target_node_id,
  }))
  return { nodes, edges }
}

export function edgeId(source: string, target: string): string {
  return `${source}:${target}`
}

function normalizedParameters(node: Block): Record<string, unknown> {
  const { operation, parameters } = node.data
  if (operation?.input_kind === 'IMAGE') {
    if (operation.code === 'resize') return { max_width: numericParameter(parameters.max_width), max_height: numericParameter(parameters.max_height) }
    if (operation.code === 'export') return parameters.format === 'JPEG' ? { format: 'JPEG', quality: numericParameter(parameters.quality) } : { format: parameters.format }
  }
  return operation?.code === 'filter' ? { ...parameters, value: numericParameter(parameters.value) } : parameters
}

export function graphPayload(nodes: Block[], edges: Edge[]): GraphPayload {
  return {
    nodes: nodes.map((node) => ({
      client_id: node.id,
      operation_version_id: node.data.operationId,
      title: node.data.title.trim(),
      parameters: normalizedParameters(node),
      position_x: node.position.x,
      position_y: node.position.y,
    })),
    edges: edges.map((edge) => ({ source_client_id: edge.source, target_client_id: edge.target })),
  }
}

export function connectionError(nodes: Block[], edges: Edge[], source: string, target: string) {
  const output = nodes.find((node) => node.id === source)?.data.operation?.output_kind
  const input = nodes.find((node) => node.id === target)?.data.operation?.input_kind
  if (!output || input !== output) return 'Connect blocks with matching input and output types.'
  if (source === target) return 'A block cannot connect to itself.'
  if (edges.some((edge) => edge.source === source || edge.target === target)) {
    return 'Each block can have one incoming and one outgoing connection.'
  }

  const following = new Map(edges.map((edge) => [edge.source, edge.target]))
  const visited = new Set([source])
  let next: string | undefined = target
  while (next !== undefined) {
    if (visited.has(next)) return 'This connection would create a cycle.'
    visited.add(next)
    next = following.get(next)
  }
  return null
}

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function numericParameter(value: unknown) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string' || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())) return null
  const numeric = Number(value)
  return Number.isFinite(numeric) ? numeric : null
}

function enumOf(operation: Operation | undefined, parameter: string, fallback: string[]) {
  const properties = operation?.parameter_contract.properties
  if (typeof properties !== 'object' || !properties || Array.isArray(properties)) return fallback
  const field: unknown = Object.fromEntries(Object.entries(properties))[parameter]
  if (typeof field !== 'object' || !field || Array.isArray(field)) return fallback
  const values: unknown = Object.fromEntries(Object.entries(field)).enum
  return Array.isArray(values) && values.every((value): value is string => typeof value === 'string')
    ? values
    : fallback
}

export function comparisonOptions(operation: Operation | undefined) {
  return enumOf(operation, 'operator', ['GT', 'LT', 'EQ'])
}

export function delimiterOptions(operation: Operation | undefined) {
  return enumOf(operation, 'delimiter', [',', ';'])
}

export function imageFormatOptions(operation: Operation | undefined) {
  return enumOf(operation, 'format', ['PNG', 'JPEG']).filter(format => format === 'PNG' || format === 'JPEG')
}

function integerBetween(value: unknown, min: number, max: number) {
  const numeric = numericParameter(value)
  return numeric !== null && Number.isSafeInteger(numeric) && numeric >= min && numeric <= max
}

export function validateDraft(name: string, nodes: Block[], edges: Edge[]): Diagnostic[] {
  const result: Diagnostic[] = []
  if (!name.trim()) result.push({ path: 'name', code: 'REQUIRED', message: 'Enter a workflow name.' })
  if (nodes.length < 1 || nodes.length > 30) {
    result.push({ path: 'graph', code: 'BLOCK_COUNT', message: 'A saved workflow needs 1–30 blocks.' })
  }

  nodes.forEach((node, index) => {
    const { operation, parameters, title } = node.data
    const add = (field: string, message: string) => result.push({
      node_client_id: node.id,
      path: `graph.nodes[${index}].${field}`,
      code: 'INVALID_FIELD',
      message,
    })
    if (!title.trim()) add('title', 'Enter a display name.')
    else if (title.trim().length > 80) add('title', 'Use at most 80 characters.')
    if (!operation || !supportsOperation(operation)) {
      add('operation_version_id', 'This operation is unavailable in the editor.')
      return
    }
    if (operation.input_kind === 'IMAGE') {
      if (operation.code === 'resize') {
        if (!integerBetween(parameters.max_width, 1, 20_000_000)) add('parameters.max_width', 'Enter a whole number from 1 to 20,000,000.')
        if (!integerBetween(parameters.max_height, 1, 20_000_000)) add('parameters.max_height', 'Enter a whole number from 1 to 20,000,000.')
      } else if (operation.code === 'export') {
        if (typeof parameters.format !== 'string' || !imageFormatOptions(operation).some(format => format === parameters.format)) add('parameters.format', 'Select PNG or JPEG.')
        if (parameters.format === 'JPEG' && !integerBetween(parameters.quality, 1, 100)) add('parameters.quality', 'Enter a whole number from 1 to 100.')
      }
      return
    }
    switch (operation.code) {
      case 'validate':
        if (!Array.isArray(parameters.required_columns)
          || parameters.required_columns.length === 0
          || !parameters.required_columns.every(nonempty)) {
          add('parameters.required_columns', 'Enter at least one required column name.')
        }
        break
      case 'filter':
        if (!nonempty(parameters.column)) add('parameters.column', 'Enter the column to filter.')
        if (!nonempty(parameters.operator) || !comparisonOptions(operation).includes(parameters.operator)) {
          add('parameters.operator', 'Select a comparison.')
        }
        if (numericParameter(parameters.value) === null) {
          add('parameters.value', 'Enter a numeric value.')
        }
        break
      case 'transform':
        if (!nonempty(parameters.source)) add('parameters.source', 'Enter the source column.')
        if (!nonempty(parameters.target)) add('parameters.target', 'Enter the new column name.')
        else if (parameters.source === parameters.target) {
          add('parameters.target', 'Use a different name for the new column.')
        }
        break
      case 'export':
        if (!nonempty(parameters.delimiter) || !delimiterOptions(operation).includes(parameters.delimiter)) {
          add('parameters.delimiter', 'Select a supported delimiter.')
        }
        break
    }
  })

  const tested: Edge[] = []
  for (const edge of edges) {
    const message = connectionError(nodes, tested, edge.source, edge.target)
    if (message) {
      result.push({
        path: 'graph.edges',
        code: 'INVALID_CONNECTION',
        message,
        edge: { source_client_id: edge.source, target_client_id: edge.target },
      })
    }
    tested.push(edge)
  }
  if (nodes.length > 1 && edges.length !== nodes.length - 1) {
    result.push({ path: 'graph.edges', code: 'DISCONNECTED', message: 'Connect all blocks into one sequence.' })
  }
  return result
}
