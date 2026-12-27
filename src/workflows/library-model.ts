import type { WorkflowCard, WorkflowCardSummary, WorkflowListQuery, WorkflowSection, WorkflowResponse } from '../contracts/workflows'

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
  if (query.section === 'pinned') params.set('pinned_only', 'true')
  if (query.section === 'archive') params.set('archived_only', 'true')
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

/** Missing pin metadata is legacy; malformed metadata is not a valid response. */
export function decodePin(value: Record<string, unknown>): boolean | undefined {
  if (!('is_pinned' in value)) return undefined
  if (typeof value.is_pinned !== 'boolean') throw new Error('Invalid workflow pin metadata.')
  return value.is_pinned
}

export function matchesSection(card: WorkflowCard, section: WorkflowSection) {
  if (section === 'archive') return card.archived_at !== null
  return card.archived_at === null && (section !== 'pinned' || card.is_pinned === true)
}

/** Reconcile pending/confirmed metadata across active, archive and pinned views.
 * Keep a view's latest version/summary, and never fabricate active-page members. */
export function reconcileCard(items: WorkflowCard[], card: WorkflowCard, section: WorkflowSection,
  q: string, insert: boolean, pinOnly = false): WorkflowCard[] {
  const match = (item: WorkflowCard) => matchesSection(item, section) && item.name.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase())
  if (items.some(item => item.id === card.id)) return items.flatMap(item => {
    if (item.id !== card.id) return [item]
    const merged = pinOnly ? { ...item, is_pinned: card.is_pinned }
      : { ...item, name: card.name, created_at: card.created_at, archived_at: card.archived_at, is_pinned: card.is_pinned }
    return match(merged) ? [merged] : []
  })
  return match(card) && insert ? [card, ...items] : items
}

export function appendCards(previous: WorkflowCard[], next: WorkflowCard[]) {
  const seen = new Set(previous.map(item => item.id))
  return [...previous, ...next.filter(item => {
    if (seen.has(item.id)) return false
    seen.add(item.id)
    return true
  })]
}

/** A saved graph may be reached by an old direct URL after archival.
 * Only active, matching metadata permits editor/launch graph retrieval. */
export function canOpenWorkflow(workflow: Pick<WorkflowResponse, 'id' | 'archived_at'>, expectedId: string): boolean {
  return workflow.id === expectedId && workflow.archived_at === null
}
