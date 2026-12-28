import { randomUUID } from 'node:crypto'
import { invalidImageParameters } from './parity-image-catalog.mjs'

export const now = () => new Date().toISOString()

function mapParams(operation, value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return []
  if (operation.input_kind === 'IMAGE') return invalidImageParameters(operation,value)
  const spec = operation.parameter_contract
  const invalid = Object.entries(spec.properties).filter(([key, validator]) => {
    const input = value[key]
    if (validator.enum) return !validator.enum.includes(input)
    if (validator.type === 'string') return typeof input !== 'string' || !input.trim()
    if (validator.type === 'number') return !Number.isFinite(input)
    if (validator.type === 'array') {
      return !Array.isArray(input) || !input.length || input.some(entry => typeof entry !== 'string' || !entry.trim())
    }
    return false
  }).map(([key]) => key)
  return [...invalid, ...Object.keys(value).filter(key => !Object.hasOwn(spec.properties, key))]
}

export function validateGraph(graph, operations) {
  const nodes = graph?.nodes
  const edges = graph?.edges
  if (!Array.isArray(nodes) || !Array.isArray(edges) || nodes.length < 1 || nodes.length > 30) {
    return [{ path: 'graph.nodes', code: 'GRAPH_INVALID', message: 'Add between 1 and 30 blocks.' }]
  }
  const fields = []
  const nodeIds = new Set()
  const operationByNode = new Map()
  for (const [index, node] of nodes.entries()) {
    const path = 'graph.nodes[' + index + ']'
    if (typeof node?.client_id !== 'string' || !node.client_id || nodeIds.has(node.client_id) ||
        typeof node.title !== 'string' || !node.title.trim() ||
        !Number.isFinite(node.position_x) || !Number.isFinite(node.position_y)) {
      fields.push({ path, code: 'GRAPH_INVALID', message: 'The block is incomplete.' })
      continue
    }
    nodeIds.add(node.client_id)
    const operation = operations.find(candidate => candidate.id === node.operation_version_id)
    if (!operation) {
      fields.push({ path, node_client_id: node.client_id, code: 'GRAPH_INVALID', message: 'Select an operation from the catalog.' })
      continue
    }
    operationByNode.set(node.client_id,operation)
    if (typeof node.parameters !== 'object' || node.parameters === null || Array.isArray(node.parameters)) {
      fields.push({ path: path + '.parameters', node_client_id: node.client_id, code: 'PARAMETERS_INVALID', message: 'Enter valid parameters.' })
    } else {
      for (const key of mapParams(operation, node.parameters)) {
        fields.push({ path: path + '.parameters.' + key, node_client_id: node.client_id, code: 'PARAMETERS_INVALID', message: 'Enter a valid value for ' + key + '.' })
      }
    }
  }
  const incoming = new Set()
  const outgoing = new Map()
  for (const [index, edge] of edges.entries()) {
    const source = edge?.source_client_id
    const target = edge?.target_client_id
    if (!nodeIds.has(source) || !nodeIds.has(target) || source === target ||
        outgoing.has(source) || incoming.has(target)) {
      fields.push({ path: 'graph.edges[' + index + ']', code: 'GRAPH_INVALID',
        message: 'Connect each block once in a single directed chain.',
        ...(typeof source === 'string' && typeof target === 'string' ? { edge } : {}) })
    }
    const sourceOperation=operationByNode.get(source), targetOperation=operationByNode.get(target)
    if (sourceOperation && targetOperation && sourceOperation.output_kind!==targetOperation.input_kind) {
      fields.push({path:'graph.edges['+index+']',code:'GRAPH_INVALID',message:'Block output and input types differ.',edge})
    }
    incoming.add(target)
    outgoing.set(source, target)
  }
  const head = nodes.find(node => node && !incoming.has(node.client_id))
  let current = head?.client_id
  const visited = new Set()
  while (current && !visited.has(current)) {
    visited.add(current)
    current = outgoing.get(current)
  }
  if (visited.size !== nodes.length || edges.length !== nodes.length - 1 || current) {
    fields.push({ path: 'graph.edges', code: 'GRAPH_INVALID', message: 'Join all blocks into one chain without a cycle.' })
  }
  return fields
}

export function saveGraph(workflow, number, graph) {
  const node_id_map = graph.nodes.map(node => ({ client_id: node.client_id, node_id: randomUUID() }))
  const ids = new Map(node_id_map.map(node => [node.client_id, node.node_id]))
  return {
    workflow,
    version: { id: randomUUID(), workflow_id: workflow.id, version: number, created_at: now(), published_at: now() },
    graph: {
      nodes: graph.nodes.map(({ client_id, operation_version_id, title, parameters, position_x, position_y }) =>
        ({ id: ids.get(client_id), operation_version_id, title, parameters, position_x, position_y })),
      edges: graph.edges.map(({ source_client_id, target_client_id }) =>
        ({ source_node_id: ids.get(source_client_id), target_node_id: ids.get(target_client_id) })),
    },
    node_id_map,
  }
}
