import { api } from '../api';
import { readImageMetadata, type ImageMetadata, type InputKind } from '../contracts/capabilities';

import { runPriorities, runStatuses } from '../contracts/runs';
import { readRecommendation, type ForecastRecommendation } from './forecast-recommendation';
import type { CreateRunRequest, ForecastAlternative, ForecastRequest, RunPriority } from '../contracts/runs';

export type Priority = RunPriority;
export const priorities = runPriorities;

export interface UploadedFile {
  id: string;
  name: string;
  size: number;
  expiresAt: number | null;
  kind: InputKind;
  image: ImageMetadata | null;
}

export interface Alternative {
  priority: Priority;
  duration: number | null;
  cost: string | null;
  evidence: ForecastAlternative['evidence_level'];
  uncertainty: string | null;
  allowed: boolean;
  reason: ForecastAlternative['blocking_reason'];
}

export type Forecast = ForecastRecommendation & {
  id: string;
  versionId: string;
  inputId: string;
  expiresAt: number;
  generatedAt: number | null;
  receivedAt: number;
  currency: string;
  accountingScope: string | null;
  alternatives: Alternative[];
};

export interface UploadIntent {
  file: File;
  key: string;
  kind: InputKind;
}

export type RunIntent = CreateRunRequest & { forecast_id: string };

type Progress = (loaded: number, total: number | null) => void;
const requestTimeoutMs = 30_000;

function withTimeout(signal: AbortSignal): AbortSignal {
  return AbortSignal.any([signal, AbortSignal.timeout(requestTimeoutMs)]);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonnegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function timestamp(value: unknown): number {
  if (typeof value !== 'string') throw new Error('Expected a timestamp.');
  const time = Date.parse(value);
  if (!Number.isFinite(time)) throw new Error('Invalid timestamp.');
  return time;
}

export function readUpload(value: unknown, kind: InputKind): UploadedFile {
  if (!isRecord(value) || !isRecord(value.validation) || !isRecord(value.availability)
      || typeof value.id !== 'string' || !value.id || typeof value.original_name !== 'string'
      || !isNonnegativeInt(value.size_bytes) || value.media_kind !== kind
      || value.validation.state !== 'PASSED' || value.availability.can_download !== true
      || value.state !== 'COMPLETE') {
    throw new Error(`The API did not confirm a usable ${kind} upload.`);
  }
  return {
    id: value.id,
    name: value.original_name,
    size: value.size_bytes,
    kind,
    image: kind === 'IMAGE' ? readImageMetadata(value) : null,
    expiresAt: value.expires_at === null ? null : timestamp(value.expires_at),
  };
}

function readAlternative(value: unknown, expectedPriority: Priority | undefined): Alternative {
  if (!isRecord(value) || !expectedPriority || value.priority !== expectedPriority) {
    throw new Error('The API returned an invalid priority order.');
  }
  const {
    predicted_ms: duration,
    predicted_cost: cost,
    evidence_level: evidence,
    uncertainty_note: uncertainty,
    launch_allowed: allowed,
    blocking_reason: reason,
  } = value;
  if ((duration !== null && !isNonnegativeInt(duration))
      || (cost !== null && (typeof cost !== 'string' || !/^\d+(\.\d+)?$/.test(cost)))
      || (evidence !== 'MEASURED' && evidence !== 'LIMITED' && evidence !== 'UNAVAILABLE')
      || (uncertainty !== null && typeof uncertainty !== 'string')
      || typeof allowed !== 'boolean'
      || (reason !== null && reason !== 'NO_ELIGIBLE_RUNTIME' && reason !== 'FORECAST_UNAVAILABLE')) {
    throw new Error('The API returned an invalid forecast alternative.');
  }
  return { priority: expectedPriority, duration, cost, evidence, uncertainty, allowed, reason };
}

function readForecast(value: unknown, versionId: string, inputId: string): Forecast {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id
      || value.workflow_version_id !== versionId || value.input_upload_id !== inputId
      || typeof value.currency !== 'string' || !/^[A-Z]{3}$/.test(value.currency)
      || !Array.isArray(value.alternatives) || value.alternatives.length !== priorities.length) {
    throw new Error('The API returned a forecast for an unexpected version or input.');
  }
  const alternatives = value.alternatives.map((item: unknown, index) => readAlternative(item, priorities[index]));
  return {
    id: value.id,
    versionId,
    inputId,
    expiresAt: timestamp(value.expires_at),
    generatedAt: typeof value.generated_at === 'string' && Number.isFinite(Date.parse(value.generated_at)) ? Date.parse(value.generated_at) : null,
    receivedAt: performance.now(),
    currency: value.currency,
    accountingScope: typeof value.accounting_scope === 'string' ? value.accounting_scope : null,
    alternatives,
    ...readRecommendation(value.recommended_priority, value.recommendation_reason, alternatives),
  };
}

function readAccepted(value: unknown, intent: RunIntent): string {
  if (!isRecord(value) || typeof value.run_id !== 'string' || !value.run_id
      || value.workflow_version_id !== intent.workflow_version_id
      || value.input_upload_id !== intent.input_upload_id || value.priority !== intent.priority
      || !runStatuses.some(status => status === value.status)) {
    throw new Error('The API did not confirm this run.');
  }
  timestamp(value.accepted_at);
  return value.run_id;
}

export function uploadInput(intent: UploadIntent, signal: AbortSignal, onProgress: Progress) {
  const form = new FormData();
  form.set('file', intent.file);
  form.set('upload_request_key', intent.key);
  return api.upload('uploads', '/uploads', value => readUpload(value, intent.kind), form, { signal, onProgress });
}

export function findUpload(intent: UploadIntent, signal: AbortSignal) {
  return api.request('uploads', `/uploads/by-request/${encodeURIComponent(intent.key)}`, value => readUpload(value, intent.kind),
    { signal: withTimeout(signal) });
}

export function requestForecast(versionId: string, inputId: string, signal: AbortSignal) {
  return api.request(
    'runs',
    `/workflow-versions/${encodeURIComponent(versionId)}/forecasts`,
    (value) => readForecast(value, versionId, inputId),
    { ...api.json({ input_upload_id: inputId } satisfies ForecastRequest), signal: withTimeout(signal) },
  );
}

export function postRun(intent: RunIntent, signal: AbortSignal) {
  return api.request('runs', '/runs', (value) => readAccepted(value, intent),
    { ...api.json(intent), signal: withTimeout(signal) });
}

export function findRun(intent: RunIntent, signal: AbortSignal) {
  const version = encodeURIComponent(intent.workflow_version_id);
  const key = encodeURIComponent(intent.request_key);
  return api.request('runs', `/workflow-versions/${version}/runs/by-request/${key}`,
    (value) => readAccepted(value, intent), { signal: withTimeout(signal) });
}

export function forecastCost(cost: string, currency: string): string {
  const [whole, fraction = ''] = cost.split('.');
  const digits = fraction.replace(/0+$/, '').padEnd(2, '0');
  return `${currency} ${whole}.${digits}`;
}
