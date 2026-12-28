import type { DraftHistoryPage } from '../contracts/proposed'
import { runStatuses, runPriorities, runtimeEnvironments, type RunStatus } from '../contracts/runs.ts'

export interface HistoryQuery { status: string; from: string; to: string; cursor: string }
export const emptyHistoryQuery: HistoryQuery = { status: '', from: '', to: '', cursor: '' }

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid history response.')
  return value as Record<string, unknown>
}
function text(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw Error('Invalid history value.')
  return value
}
function member<T extends string>(value: unknown, values: readonly T[]): T {
  const match = values.find(item => item === value)
  if (!match) throw Error('Invalid history value.')
  return match
}
function timestamp(value: unknown): string {
  const result = text(value)
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(result) || !Number.isFinite(Date.parse(result)) ||
    new Date(result.slice(0, 10) + 'T00:00:00Z').toISOString().slice(0, 10) !== result.slice(0, 10) || Number(result.slice(11, 13)) > 23) throw Error('Invalid history date.')
  return result
}

/** Draft §9 plus the S07 fixture, not a published backend response contract. */
export function decodeDraftHistoryPage(value: unknown): DraftHistoryPage {
  const data = object(value)
  if (!Array.isArray(data.items)) throw Error('Invalid history list.')
  const items = data.items.map(value => {
    const item = object(value), version = object(item.workflow_version)
    if (!Number.isSafeInteger(version.version) || Number(version.version) < 1 || !Array.isArray(item.selected_environments)) throw Error('Invalid history version.')
    const accepted_at = timestamp(item.accepted_at)
    const finished_at = item.finished_at === null ? null : timestamp(item.finished_at)
    if (finished_at && Date.parse(finished_at) < Date.parse(accepted_at)) throw Error('Invalid history dates.')
    return {
      run_id: text(item.run_id), accepted_at, finished_at,
      status: member(item.status, runStatuses), priority: member(item.priority, runPriorities),
      workflow_version: { id: text(version.id), version: Number(version.version) },
      selected_environments: item.selected_environments.map(value => member(value, runtimeEnvironments)),
      result_availability: member(item.result_availability, ['AVAILABLE', 'PARTIAL', 'UNAVAILABLE', 'NOT_READY'] as const),
    }
  })
  if (new Set(items.map(item => item.run_id)).size !== items.length) throw Error('Duplicate history run.')
  return { items, next_cursor: data.next_cursor === null ? null : text(data.next_cursor) }
}

export function readHistoryQuery(search: string): HistoryQuery {
  const params = new URLSearchParams(search)
  return Object.fromEntries(Object.keys(emptyHistoryQuery).map(key => [key, params.get(key) ?? ''])) as unknown as HistoryQuery
}
export function historyQueryError(query: HistoryQuery): string | null {
  if (query.status && !runStatuses.includes(query.status as RunStatus)) return 'Choose a supported status.'
  for (const value of [query.from, query.to]) {
    if (value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value)) return 'Choose valid dates.'
  }
  return query.from && query.to && query.from > query.to ? 'From must be on or before To.' : null
}
/** Calendar dates use UTC boundaries in this preview; the final API must confirm semantics. */
export function historySearch(query: HistoryQuery, wire = false): string {
  const params = new URLSearchParams()
  if (query.status) params.set('status', query.status)
  if (query.from) params.set('from', wire ? query.from + 'T00:00:00.000Z' : query.from)
  if (query.to) params.set('to', wire ? query.to + 'T23:59:59.999Z' : query.to)
  if (query.cursor) params.set('cursor', query.cursor)
  return params.size ? '?' + params.toString() : ''
}
export const workflowHistoryPath = (id: string) => '/workflows/' + encodeURIComponent(id) + '/history'

export interface HistoryReturn { ownerId: string; workflowId: string; runId: string; returnTo: string; index: number }
export function readHistoryReturn(value: unknown, ownerId: string, runId: string): HistoryReturn | null {
  if (!value || typeof value !== 'object') return null
  const data = value as Record<string, unknown>
  if (data.ownerId !== ownerId || data.runId !== runId || typeof data.workflowId !== 'string' ||
    !/^[a-zA-Z0-9-]+$/.test(data.workflowId) || typeof data.returnTo !== 'string' || !Number.isSafeInteger(data.index)) return null
  const [path, search = ''] = data.returnTo.split('?')
  if (path !== workflowHistoryPath(data.workflowId) || historyQueryError(readHistoryQuery(search))) return null
  return data as unknown as HistoryReturn
}
