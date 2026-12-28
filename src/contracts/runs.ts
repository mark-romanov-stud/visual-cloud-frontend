import type { ImageFormat } from './capabilities';
import type { JsonObject } from './http';
import type { GraphResponse } from './workflows';

export const runPriorities = ['BALANCED', 'FASTEST', 'CHEAPEST'] as const;
export const runStatuses = ['ACCEPTED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED'] as const;
export const nodeStatuses = ['PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'SKIPPED', 'CANCELLED'] as const;
export const attemptStatuses = ['QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED'] as const;
export const runtimeEnvironments = ['WORKER', 'LAMBDA', 'FARGATE'] as const;

export type RunPriority = (typeof runPriorities)[number];
export type RunStatus = (typeof runStatuses)[number];
export type NodeStatus = (typeof nodeStatuses)[number];
export type AttemptStatus = (typeof attemptStatuses)[number];
export type RuntimeEnvironment = (typeof runtimeEnvironments)[number];

export interface UploadRequestFields {
  upload_request_key: string;
}

type UploadMedia = { media_kind: 'CSV'; decoded_pixels: null } | {
  media_kind: 'IMAGE'; image_format: ImageFormat; width: number; height: number; decoded_pixels: number;
};

interface UploadBase {
  id: string;
  original_name: string;
  size_bytes: number;
  created_at: string;
  expires_at: string | null;
  state: 'COMPLETE';
  availability: { can_download: true; reason: null };
  validation: { state: 'PASSED'; safe_message: null };
}

export type UploadResponse = UploadBase & UploadMedia;

export type RunUploadResponse = Omit<UploadBase, 'state' | 'availability'> & UploadMedia & (
  | Pick<UploadBase, 'state' | 'availability'>
  | { state: 'EXPIRED'; availability: { can_download: false; reason: 'UPLOAD_EXPIRED' } }
);

export interface ForecastRequest {
  input_upload_id: string;
}

export interface CreateRunRequest extends ForecastRequest {
  workflow_version_id: string;
  priority: RunPriority;
  /** A forecast UUID or the literal 'local'. */
  forecast_id?: string;
  request_key: string;
}

export interface ForecastAlternative {
  priority: RunPriority;
  predicted_ms: number | null;
  predicted_cost: string | null;
  evidence_level: 'MEASURED' | 'LIMITED' | 'UNAVAILABLE';
  uncertainty_note: string | null;
  launch_allowed: boolean;
  blocking_reason: 'NO_ELIGIBLE_RUNTIME' | 'FORECAST_UNAVAILABLE' | null;
}

interface ForecastResponseBase {
  id: string;
  workflow_version_id: string;
  input_upload_id: string;
  policy_version_id: string;
  cost_model_id: string;
  generated_at: string;
  expires_at: string;
  currency: string;
  rate_date: string;
  accounting_scope: string;
  alternatives: ForecastAlternative[];
}

/** BE-14.6 sends an advisory pair; older servers may omit both fields. */
export type ForecastResponse = ForecastResponseBase & (
  | { recommended_priority: RunPriority; recommendation_reason: string }
  | { recommended_priority: null; recommendation_reason: null }
  | { recommended_priority?: never; recommendation_reason?: never }
);

export interface AcceptedRunResponse {
  run_id: string;
  status: RunStatus;
  workflow_version_id: string;
  input_upload_id: string;
  priority: RunPriority;
  accepted_at: string;
}

export interface CostModel {
  id: string;
  version: number;
  currency: string;
  rate_date: string;
  accounting_scope: string;
}

export interface AttemptMeasurements {
  processing_ms: number | null;
  actual_cpu_seconds: number | null;
  peak_memory_bytes: number | null;
  billed_ms: number | null;
  modeled_cost: string | null;
  cost_model: CostModel | null;
  unavailable_reason: string | null;
  recorded_at: string;
}

export interface RunMeasurements {
  end_to_end_ms: number | null;
  modeled_cost: string | null;
  cost_model: CostModel | null;
  allocated_idle_cost: string | null;
  observation_window_start: string | null;
  observation_window_end: string | null;
  unavailable_reason: string | null;
  recorded_at: string;
}

export interface RunOutput {
  upload: RunUploadResponse;
  source_attempt_id: string;
}

export interface RunSnapshotResponse {
  revision: number;
  observed_at: string;
  run: Omit<AcceptedRunResponse, 'run_id'> & {
    id: string;
    policy_version_id: string | null;
    started_at: string | null;
    finished_at: string | null;
    error_code: string | null;
    safe_error_message: string | null;
    cancel_requested_at: string | null;
  };
  workflow: { id: string; name: string; version: { id: string; version: number }; graph: GraphResponse };
  input: RunUploadResponse;
  nodes: {
    execution_id: string;
    node_id: string;
    status: NodeStatus;
    status_reason: string | null;
    current_attempt: number | null;
    retry: { scheduled: true; next_at: string } | null;
  }[];
  results: RunOutput[];
  intermediate_files: RunOutput[];
  measurements: RunMeasurements | null;
  capabilities: { can_cancel: boolean; can_run_again: true };
}

/** A named SSE frame with its data field parsed from JSON. */
export interface RunSnapshotEvent {
  event: 'run_snapshot' | 'resync';
  id: string;
  data: RunSnapshotResponse;
}

export interface RunNodeResponse {
  run_id: string;
  execution_id: string;
  node_id: string;
  operation: {
    code: 'validate' | 'filter' | 'transform' | 'resize' | 'export';
    version: 1;
    parameters: JsonObject;
  };
  status: NodeStatus;
  status_reason: string | null;
  decisions: {
    id: string;
    execution_id: string;
    attempt: number;
    input_upload_id: string;
    policy_version: { id: string; version: number };
    selected_candidate_id: string | null;
    is_fallback: boolean;
    explanation: string;
    created_at: string;
    sealed_at: string;
    candidates: {
      id: string;
      runtime_configuration: {
        id: string;
        environment: RuntimeEnvironment;
        version: number;
        region: string;
        execution_model: string;
        cpu_units: number | null;
        memory_mib: number;
      };
      eligible: boolean;
      exclusion_reason: string | null;
      predicted_ms: number | null;
      predicted_cost: string | null;
      cost_model: CostModel;
      evidence_level: string;
      uncertainty_note: string | null;
      observation_id: string | null;
      sample_count: number;
      worker_capacity?: {
        window_ms: number; provisioned_worker_ms: number; processing_ms: number; allocated_worker_ms: string;
        utilization: number | null; idle_fraction: number | null; idle_cost: string;
        load: { source_id: string; provisioned_worker_ms: number; busy_worker_ms: number } | null;
      };
    }[];
  }[];
  attempts: {
    id: string;
    selection_decision_id: string | null;
    attempt_number: number;
    status: AttemptStatus;
    queued_at: string;
    started_at: string | null;
    finished_at: string | null;
    error_code: string | null;
    safe_error_message: string | null;
    input: RunUploadResponse;
    output: RunUploadResponse | null;
    measurements: AttemptMeasurements | null;
  }[];
}
