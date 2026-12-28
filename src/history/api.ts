import { api } from '../api'
import { decodeHistoryPage, historyWireQuery } from './model'

export function listWorkflowRuns(workflowId: string, cursor: string, signal: AbortSignal) {
  return api.request('runs', '/runs'+historyWireQuery(workflowId,cursor),decodeHistoryPage,{signal})
}
