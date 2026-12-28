/** Browser-facing HTTP types (BE-11 CSV and BE-12 IMAGE). */
import type { ImageFormat, InputKind } from './capabilities';
import type { ProfileFields } from './session-features';
export type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject;
export type JsonObject = { [key: string]: JsonValue };

export interface CursorPage<T> {
  items: T[];
  next_cursor: string | null;
}

export type ErrorCode =
  | 'INVALID_REQUEST' | 'AUTH_REQUIRED' | 'INVALID_CREDENTIALS' | 'ORIGIN_FORBIDDEN'
  | 'REGISTRATION_UNAVAILABLE' | 'REGISTRATION_RATE_LIMITED'
  | 'EMAIL_VERIFICATION_REQUIRED' | 'EMAIL_VERIFICATION_INVALID' | 'EMAIL_VERIFICATION_RATE_LIMITED'
  | 'PASSWORD_RESET_INVALID' | 'PASSWORD_RESET_RATE_LIMITED'
  | 'RESOURCE_UNAVAILABLE' | 'VERSION_CONFLICT' | 'REQUEST_KEY_CONFLICT' | 'FORECAST_STALE'
  | 'REQUEST_TOO_LARGE' | 'UPLOAD_EXPIRED' | 'UPLOAD_DELETED' | 'UPLOAD_TOO_LARGE'
  | 'UNSUPPORTED_FILE_TYPE' | 'INVALID_JSON' | 'INPUT_INVALID' | 'INPUT_KIND_MISMATCH' | 'IMAGE_INVALID'
  | 'IMAGE_ANIMATION_UNSUPPORTED' | 'IMAGE_PIXEL_LIMIT_EXCEEDED' | 'OUTPUT_INVALID' | 'NO_ELIGIBLE_RUNTIME' | 'FORECAST_UNAVAILABLE'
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

export interface RegistrationAvailability { enabled: boolean }

export interface RegistrationRequest {
  email: string;
  username: string;
  password: string;
}

export interface SessionResponse {
  user: { id: string; email: string; username: string } & ProfileFields;
  capabilities: {
    registration: boolean;
    workflow_management: boolean;
    profile_editing?: boolean;
    history: boolean;
    detailed_measurements: false;
    cancellation: boolean;
    mobile_saved_run: false;
    research: false;
    supported_input_kinds: InputKind[];
    supported_image_formats?: ImageFormat[];
    max_image_pixels?: number;
    json_to_csv?: boolean;
    max_upload_bytes: number;
    max_graph_nodes: number;
  };
}
