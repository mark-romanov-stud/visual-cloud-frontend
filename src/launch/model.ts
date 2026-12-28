import { ApiError } from '../api';
import { retryAfterDeadline } from '../shared/recovery/retry-after';
import { retryAfterSeconds } from '../auth/mail-validation';
import type { InputKind } from '../contracts/capabilities';
import type { WorkflowVersion } from '../workflows/api';
import { forecastCost } from './api';
import type { Alternative, Forecast, Priority, RunIntent, UploadedFile, UploadIntent } from './api';

export interface Problem {
  message: string;
  correlationId?: string;
  retryAt?: number;
}

export type Recovery = 'lookup' | 'send';
export type WorkflowInfo =
  | { kind: 'loading' }
  | { kind: 'failed'; problem: Problem }
  | { kind: 'loaded'; name: string; version: WorkflowVersion; inputKind: InputKind };

export type UploadState =
  | { kind: 'empty' }
  | { kind: 'uploading'; intent: UploadIntent; percent: number | null }
  | { kind: 'checking' | 'looking-up'; intent: UploadIntent }
  | { kind: 'failed'; intent: UploadIntent; problem: Problem; recovery?: Recovery }
  | { kind: 'ready'; file: UploadedFile; convertedFromJson: boolean };

export type ForecastState =
  | { kind: 'empty' | 'loading' }
  | { kind: 'failed'; problem: Problem }
  | { kind: 'ready'; forecast: Forecast };

export type RunState =
  | { kind: 'idle' }
  | { kind: 'claiming' | 'sending' | 'looking-up' }
  | { kind: 'uncertain'; intent: RunIntent; recovery: Recovery; problem: Problem }
  | { kind: 'failed' | 'blocked'; problem: Problem };

export function fileLimitLabel(bytes: number) {
  const mib = bytes / (1024 * 1024);
  return Number.isInteger(mib) ? `${mib} MiB (${bytes.toLocaleString('en-US')} bytes)` : `${bytes.toLocaleString('en-US')} bytes`;
}

const uploadErrors: Record<string, string> = {
  INVALID_JSON: 'Choose a nonempty JSON array of flat objects with matching unique fields and string, finite number or boolean values.',
  UPLOAD_TOO_LARGE: 'The file exceeds the maximum upload size.',
  UNSUPPORTED_FILE_TYPE: 'Choose a supported file format.',
  IMAGE_INVALID: 'The service could not decode this image. Choose a valid static PNG or JPEG.',
  IMAGE_ANIMATION_UNSUPPORTED: 'Animated images are not supported. Choose a static PNG or JPEG.',
  IMAGE_PIXEL_LIMIT_EXCEEDED: 'The decoded image exceeds the maximum pixel limit.',
  INPUT_KIND_MISMATCH: 'The selected file type does not match the first workflow operation.',
};

export const priorityLabels: Record<Priority, string> = {
  BALANCED: 'Balanced',
  FASTEST: 'Fastest',
  CHEAPEST: 'Cheapest',
};

export function apiProblem(error: unknown, fallback: string): Problem {
  if (!(error instanceof ApiError)) return { message: fallback };
  const fieldMessage = error.status === 422 ? error.fieldErrors[0]?.message : undefined;
  return {
    message: fieldMessage || uploadErrors[error.code] || error.message || fallback,
    correlationId: error.correlationId || undefined,
    retryAt: retryAfterDeadline(error, retryAfterSeconds),
  };
}

export function ambiguous(error: unknown): boolean {
  return !(error instanceof ApiError) || error.status === 0 || error.status === 408 || error.status >= 500;
}

export function eligibleAfter(expiry: number | null, time: number): boolean {
  return expiry === null || expiry > time;
}

export function versionSteps(version: WorkflowVersion) {
  const incoming = new Set(version.graph.edges.map((edge) => edge.target_node_id));
  const successors = new Map(version.graph.edges.map((edge) => [edge.source_node_id, edge.target_node_id]));
  const byId = new Map(version.graph.nodes.map((node) => [node.id, node]));
  const ordered = new Map<string, string>();
  let node = version.graph.nodes.find(({ id }) => !incoming.has(id));
  while (node && !ordered.has(node.id)) {
    ordered.set(node.id, node.title);
    const next = successors.get(node.id);
    node = next === undefined ? undefined : byId.get(next);
  }
  for (const remaining of version.graph.nodes) ordered.set(remaining.id, remaining.title);
  return [...ordered.entries()];
}

export function estimates(alternative: Alternative, currency: string): string {
  const duration = alternative.duration === null ? 'Time unavailable' : `≈ ${alternative.duration / 1000} s`;
  const cost = alternative.cost === null ? 'Cost unavailable' : `≈ ${forecastCost(alternative.cost, currency)}`;
  return `${cost} · ${duration}`;
}

export function blockingMessage(alternative: Alternative): string {
  if (alternative.reason === 'NO_ELIGIBLE_RUNTIME') return 'No eligible runtime for this input and priority.';
  if (alternative.reason === 'FORECAST_UNAVAILABLE') return 'Forecast unavailable for this input and priority.';
  return 'This priority cannot run with the selected file.';
}
