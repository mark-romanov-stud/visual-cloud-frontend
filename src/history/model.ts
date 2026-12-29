import { historyFailureCategories, historyFailureCodes, historyOperations, type RunHistoryPage, type RunHistoryItem } from '../contracts/run-history.ts'
import { runStatuses, runPriorities, nodeStatuses, runtimeEnvironments, type RunStatus } from '../contracts/runs.ts'

export interface HistoryQuery { status: string; from: string; to: string; cursor: string }
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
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

function uuid(value: unknown): string {const id=text(value);if(!uuidPattern.test(id))throw Error('Invalid history identifier.');return id}

/** Strict published RTO; refuse fabricated file availability, invalid enum values
 * or duplicate run/node ids. The server controls cursors, not client time. */
export function decodeHistoryPage(value: unknown): RunHistoryPage {
  const data = object(value)
  if (!Array.isArray(data.items) || data.items.length>50) throw Error('Invalid history list.')
  const items = data.items.map((value):RunHistoryItem => {
    const item = object(value)
    if (!Number.isSafeInteger(item.workflow_version) || Number(item.workflow_version) < 1 || !Array.isArray(item.steps)) throw Error('Invalid history version.')
    const accepted_at = timestamp(item.accepted_at)
    const started_at = item.started_at === null ? null : timestamp(item.started_at)
    const finished_at = item.finished_at === null ? null : timestamp(item.finished_at)
    if (started_at && Date.parse(started_at)<Date.parse(accepted_at) || finished_at && Date.parse(finished_at)<Date.parse(started_at??accepted_at)) throw Error('Invalid history dates.')
    const status=member(item.status,runStatuses)
    const steps=item.steps.map(value=>{const step=object(value);return {node_id:uuid(step.node_id),operation:member(step.operation,historyOperations),status:member(step.status,nodeStatuses),selected_environment:step.selected_environment===null?null:member(step.selected_environment,runtimeEnvironments)}})
    if (new Set(steps.map(step=>step.node_id)).size!==steps.length)throw Error('Duplicate history step.')
    const diagnostic=item.failure===null?null:object(item.failure)
    if ((status==='FAILED')!==Boolean(diagnostic))throw Error('Invalid run failure.')
    const failure=diagnostic? {node_id:diagnostic.node_id===null?null:uuid(diagnostic.node_id),operation:diagnostic.operation===null?null:member(diagnostic.operation,historyOperations),category:member(diagnostic.category,historyFailureCategories),code:member(diagnostic.code,historyFailureCodes),safe_message:text(diagnostic.safe_message)}:null
    if(failure?.node_id&&!steps.some(step=>step.node_id===failure.node_id&&step.status==='FAILED'&&(failure.operation===null||step.operation===failure.operation)))throw Error('Invalid failure step.')
    return { run_id: uuid(item.run_id),workflow_version_id:uuid(item.workflow_version_id),workflow_version:Number(item.workflow_version),accepted_at,started_at,finished_at,status,priority:member(item.priority,runPriorities),steps,failure }
  })
  if (new Set(items.map(item => item.run_id)).size !== items.length) throw Error('Duplicate history run.')
  const next_cursor=data.next_cursor===null?null:uuid(data.next_cursor)
  if(next_cursor!==null&&(items.length!==50||items.at(-1)?.run_id!==next_cursor))throw Error('Invalid history cursor.')
  return { items,next_cursor }
}

export function readHistoryQuery(search: string): HistoryQuery {
  const params = new URLSearchParams(search)
  return Object.fromEntries(Object.keys(emptyHistoryQuery).map(key => [key, params.get(key) ?? ''])) as unknown as HistoryQuery
}
export function historyQueryError(query: HistoryQuery): string | null {
  if (query.cursor && !uuidPattern.test(query.cursor)) return 'Invalid history cursor.'
  if (query.status && !runStatuses.includes(query.status as RunStatus)) return 'Choose a supported status.'
  for (const value of [query.from, query.to]) {
    if (value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value)) return 'Choose valid dates.'
  }
  return query.from && query.to && query.from > query.to ? 'From must be on or before To.' : null
}
/** Status/date are local display preferences, never server query fields. */
export function historySearch(query: HistoryQuery): string {
  const params = new URLSearchParams()
  if (query.status) params.set('status', query.status)
  if (query.from) params.set('from', query.from)
  if (query.to) params.set('to', query.to)
  if (query.cursor) params.set('cursor', query.cursor)
  return params.size ? '?' + params.toString() : ''
}
export function historyWireQuery(workflowId: string, cursor: string) {
  const params=new URLSearchParams({workflow_id:uuid(workflowId)})
  if(cursor)params.set('cursor',uuid(cursor))
  return '?'+params.toString()
}
export function filterHistoryPage(items:readonly RunHistoryItem[],query:HistoryQuery) {
  return items.filter(item=>(!query.status||item.status===query.status)&&(!query.from||new Date(item.accepted_at).toISOString().slice(0,10)>=query.from)&&(!query.to||new Date(item.accepted_at).toISOString().slice(0,10)<=query.to))
}
export const workflowHistoryPath = (id: string) => '/workflows/' + encodeURIComponent(id) + '/history'

export interface HistoryReturn { ownerId: string; sessionGeneration: string; workflowId: string; runId: string; returnTo: string; index: number }
export function readHistoryReturn(value: unknown, ownerId: string, runId: string, sessionGeneration: string): HistoryReturn | null {
  if (!value || typeof value !== 'object') return null
  const data = value as Record<string, unknown>
  if (data.ownerId !== ownerId || data.sessionGeneration !== sessionGeneration || data.runId !== runId || typeof data.workflowId !== 'string' ||
    !uuidPattern.test(data.workflowId) || !uuidPattern.test(runId) || typeof data.returnTo !== 'string' || !Number.isSafeInteger(data.index)) return null
  const [path, search = ''] = data.returnTo.split('?')
  if (path !== workflowHistoryPath(data.workflowId) || historyQueryError(readHistoryQuery(search))) return null
  return data as unknown as HistoryReturn
}
