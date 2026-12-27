import type { WorkflowCardSummary, WorkflowListQuery } from '../contracts/workflows'

/** An absent summary is not the same as a published workflow with zero steps. */
export function decodeCardSummary(data: Record<string, unknown>): WorkflowCardSummary | undefined {
  if (!('input_kind' in data || 'node_count' in data || 'operation_codes' in data)) return undefined
  const { input_kind, node_count, operation_codes } = data
  if ((input_kind !== null && input_kind !== 'CSV' && input_kind !== 'IMAGE') ||
    typeof node_count !== 'number' || !Number.isInteger(node_count) || node_count < 0 || node_count > 30 ||
    !Array.isArray(operation_codes) || operation_codes.length !== node_count ||
    operation_codes.some(code => typeof code !== 'string' || !code.trim())) {
    throw new Error('Invalid workflow card summary.')
  }
  return { input_kind, node_count, operation_codes: operation_codes as string[] }
}

export function workflowListSearch(query: WorkflowListQuery): string {
  const params = new URLSearchParams()
  const q = query.q?.trim()
  if (q) {
    if (q.length > 120) throw new Error('Search must be at most 120 characters.')
    params.set('q', q)
  }
  if (query.sort) params.set('sort', query.sort)
  if (query.cursor !== undefined) params.set('cursor', query.cursor)
  const text = params.toString()
  return text ? `?${text}` : ''
}
