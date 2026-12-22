/** Browser-facing HTTP types verified against visual-cloud-backend 46a6bd5. */
export type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject;
export type JsonObject = { [key: string]: JsonValue };

export interface CursorPage<T> {
  items: T[];
  next_cursor: string | null;
}

export type ErrorCode =
  | 'INVALID_REQUEST' | 'AUTH_REQUIRED' | 'INVALID_CREDENTIALS' | 'ORIGIN_FORBIDDEN'
  | 'RESOURCE_UNAVAILABLE' | 'VERSION_CONFLICT' | 'REQUEST_KEY_CONFLICT' | 'FORECAST_STALE'
  | 'REQUEST_TOO_LARGE' | 'UPLOAD_EXPIRED' | 'UPLOAD_DELETED' | 'UPLOAD_TOO_LARGE'
  | 'UNSUPPORTED_FILE_TYPE' | 'INPUT_INVALID' | 'NO_ELIGIBLE_RUNTIME' | 'FORECAST_UNAVAILABLE'
  | 'ATTEMPT_OUTPUT_CONFLICT' | 'GRAPH_INVALID' | 'PARAMETERS_INVALID'
  | 'SERVICE_UNAVAILABLE' | 'INTERNAL_ERROR';

export interface ErrorResponse {
  error: {
    code: ErrorCode;
    message: string;
    field_errors: {
      path: string;
      code: string;
      message: string;
      node_client_id?: string;
      edge?: { source_client_id: string; target_client_id: string };
    }[];
    current_version_id?: string;
    retryable: boolean;
    correlation_id: string;
  };
}

export interface SessionResponse {
  user: { id: string; email: string; username: string };
  capabilities: {
    registration: false;
    workflow_management: false;
    history: false;
    detailed_measurements: false;
    cancellation: false;
    mobile_saved_run: false;
    research: false;
    supported_input_kinds: ['CSV'];
    max_upload_bytes: 10_485_760;
    max_graph_nodes: 30;
  };
}
