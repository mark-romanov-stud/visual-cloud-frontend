import type { CursorPage } from './http'
import type { NodeStatus, RunPriority, RunStatus, RuntimeEnvironment } from './runs'

/** Published workflow run history RTO (backend 1053487). File availability is
 * deliberately not included; open the exact run snapshot for artifact state. */
export const historyOperations = ['validate','filter','transform','resize','export'] as const
export type HistoryOperation = typeof historyOperations[number]
export const historyFailureCategories = ['INPUT','OUTPUT','SELECTION','EXECUTOR','UNKNOWN'] as const
export type HistoryFailureCategory = typeof historyFailureCategories[number]
export const historyFailureCodes = ['INPUT_CSV_INVALID','INPUT_IMAGE_INVALID','INPUT_COLUMN_MISSING','INPUT_NUMBER_INVALID','INPUT_COLUMN_CONFLICT','INPUT_UNAVAILABLE','OUTPUT_INVALID','EXECUTOR_JOB_REJECTED','EXECUTOR_JOB_TOO_LARGE','EXECUTOR_CONFIGURATION_ERROR','EXECUTOR_ENVIRONMENT_FAILED','NO_ELIGIBLE_RUNTIME','FORECAST_UNAVAILABLE','RUN_FAILED'] as const

export interface RunHistoryStep {
  node_id: string
  operation: HistoryOperation
  status: NodeStatus
  selected_environment: RuntimeEnvironment | null
}
export interface RunHistoryFailure {
  node_id: string | null
  operation: HistoryOperation | null
  category: HistoryFailureCategory
  code: typeof historyFailureCodes[number]
  safe_message: string
}
export interface RunHistoryItem {
  run_id: string
  workflow_version_id: string
  workflow_version: number
  priority: RunPriority
  status: RunStatus
  accepted_at: string
  started_at: string | null
  finished_at: string | null
  steps: RunHistoryStep[]
  failure: RunHistoryFailure | null
}
export type RunHistoryPage = CursorPage<RunHistoryItem>
