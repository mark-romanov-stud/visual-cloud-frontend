import { api } from '../api'
import { historyPreviewAvailable } from './availability'
import { decodeDraftHistoryPage, historySearch, type HistoryQuery } from './model'

/** Draft transport is reachable only through the explicitly started local mock server. */
export function listWorkflowRuns(workflowId: string, query: HistoryQuery, signal: AbortSignal) {
  if (!historyPreviewAvailable) throw Error('Workflow history is unavailable.')
  return api.request('runs', '/workflows/' + encodeURIComponent(workflowId) + '/runs' + historySearch(query, true), decodeDraftHistoryPage, { signal })
}
