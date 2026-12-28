import { attemptStatuses, nodeStatuses, runPriorities, runStatuses, runtimeEnvironments } from '../contracts/runs.ts';
import { readImageMetadata, type ImageMetadata } from '../contracts/capabilities.ts';
import { mockCancelledStatus } from '../contracts/proposed.ts';
import type { PreviewMetadata } from './preview-model.ts';

const runStates = [...runStatuses, mockCancelledStatus];
const nodeStates = [...nodeStatuses, mockCancelledStatus];
const attemptStates = [...attemptStatuses, mockCancelledStatus];

function invalid(): never {
  throw new Error('The server returned an invalid run record.');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function record(value: unknown) {
  if (!isRecord(value)) invalid();
  return value;
}

function str(value: unknown) {
  if (typeof value !== 'string') invalid();
  return value;
}

function integer(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) invalid();
  return value;
}

function coordinate(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value)) invalid();
  return value;
}

function bool(value: unknown) {
  if (typeof value !== 'boolean') invalid();
  return value;
}

function timestamp(value: unknown) {
  const date = str(value);
  if (Number.isNaN(Date.parse(date))) invalid();
  return date;
}

function decimal(value: unknown) {
  const digits = str(value);
  if (!/^\d+(?:\.\d+)?$/.test(digits)) invalid();
  return digits;
}

function member<T extends string>(value: unknown, choices: readonly T[]): T {
  const text = str(value);
  const match = choices.find(choice => choice === text);
  if (match === undefined) invalid();
  return match;
}

function optional<T>(value: unknown, read: (input: unknown) => T) {
  return value === null || value === undefined ? null : read(value);
}

function list<T>(value: unknown, read: (input: unknown) => T): T[] {
  if (!Array.isArray(value)) invalid();
  return value.map(read);
}

function version(value: unknown) {
  const item = record(value);
  return { id: str(item.id), version: integer(item.version) };
}

function graphNode(value: unknown) {
  const item = record(value);
  return {
    id: str(item.id), title: str(item.title),
    x: coordinate(item.position_x), y: coordinate(item.position_y),
  };
}

function graphEdge(value: unknown) {
  const item = record(value);
  return { source: str(item.source_node_id), target: str(item.target_node_id) };
}

export interface RunUpload {
  id: string;
  name: string;
  media: string;
  bytes: number | null;
  previewMetadata: PreviewMetadata;
  expiresAt: string | null;
  canDownload: boolean;
  unavailableReason: string | null;
  image?: ImageMetadata | null;
}

function upload(value: unknown): RunUpload {
  const item = record(value);
  const availability = record(item.availability);
  let image: ImageMetadata | null = null;
  // Historical run records may predate metadata or retained output bytes.
  if (item.media_kind === 'IMAGE') {
    try { image = readImageMetadata(item); } catch { /* Missing/unrecognized metadata remains unavailable. */ }
  }
  const bytes = optional(item.size_bytes, integer);
  const expiresAt = optional(item.expires_at, timestamp);
  const canDownload = bool(availability.can_download);
  const media = str(item.media_kind);
  return {
    id: str(item.id),
    name: str(item.original_name),
    media, image, bytes, expiresAt, canDownload,
    previewMetadata: {
      state: optional(item.state, str),
      availability: { can_download: canDownload },
      expires_at: item.expires_at === undefined ? undefined : expiresAt,
      size_bytes: bytes,
      media_kind: media,
      image_format: image?.format ?? null,
      width: image?.width ?? null,
      height: image?.height ?? null,
      decoded_pixels: image?.pixels ?? null,
    },
    unavailableReason: optional(availability.reason, str),
  };
}

function artifact(value: unknown) {
  const item = record(value);
  return { file: upload(item.upload), attemptId: str(item.source_attempt_id) };
}

function nodeState(value: unknown) {
  const item = record(value);
  const retry = optional(item.retry, record);
  return {
    nodeId: str(item.node_id),
    executionId: str(item.execution_id),
    status: member(item.status, nodeStates),
    reason: optional(item.status_reason, str),
    currentAttempt: optional(item.current_attempt, integer),
    retryAt: retry?.scheduled === true ? timestamp(retry.next_at) : null,
  };
}

function costModel(value: unknown) {
  const item = record(value);
  return {
    id: str(item.id), version: integer(item.version), currency: str(item.currency),
    rateDate: str(item.rate_date), accountingScope: str(item.accounting_scope),
  };
}

function measurements(value: unknown) {
  const item = record(value);
  return {
    observedMs: optional(item.end_to_end_ms, integer),
    modeledCost: optional(item.modeled_cost, decimal),
    costModel: optional(item.cost_model, costModel),
    allocatedIdleCost: optional(item.allocated_idle_cost, decimal),
    unavailableReason: optional(item.unavailable_reason, str),
  };
}

export function decodeRunSnapshot(value: unknown) {
  const item = record(value);
  const run = record(item.run);
  const workflow = record(item.workflow);
  const savedVersion = version(workflow.version);
  const graph = record(workflow.graph);
  const nodes = list(graph.nodes, graphNode);
  const edges = list(graph.edges, graphEdge);
  const states = list(item.nodes, nodeState);
  const ids = new Set(nodes.map(node => node.id));
  const stateIds = new Set(states.map(node => node.nodeId));
  if (savedVersion.id !== run.workflow_version_id || ids.size !== nodes.length
    || stateIds.size !== states.length || states.some(node => !ids.has(node.nodeId))
    || edges.some(edge => !ids.has(edge.source) || !ids.has(edge.target))) invalid();

  const input = upload(item.input);
  if (input.id !== run.input_upload_id) invalid();

  return {
    revision: integer(item.revision),
    observedAt: timestamp(item.observed_at),
    run: {
      id: str(run.id), status: member(run.status, runStates),
      priority: member(run.priority, runPriorities),
      acceptedAt: timestamp(run.accepted_at),
      startedAt: optional(run.started_at, timestamp),
      finishedAt: optional(run.finished_at, timestamp),
      failureCode: optional(run.error_code, str),
      failureMessage: optional(run.safe_error_message, str),
      cancelRequestedAt: optional(run.cancel_requested_at, timestamp),
    },
    workflow: { id: str(workflow.id), name: str(workflow.name), version: savedVersion, nodes, edges },
    input, states,
    results: list(item.results, artifact),
    intermediateFiles: list(item.intermediate_files, artifact),
    measurements: optional(item.measurements, measurements),
    canCancel: record(item.capabilities).can_cancel === true,
    canRunAgain: bool(record(item.capabilities).can_run_again),
  };
}

function workerCapacity(value: unknown) {
  const item = record(value);
  const load = optional(item.load, record);
  return {
    windowMs: optional(item.window_ms, integer), provisionedMs: optional(item.provisioned_worker_ms, integer),
    processingMs: optional(item.processing_ms, integer), allocatedMs: optional(item.allocated_worker_ms, decimal),
    utilization: optional(item.utilization, coordinate), idleFraction: optional(item.idle_fraction, coordinate),
    idleCost: optional(item.idle_cost, decimal),
    load: load && {
      sourceId: optional(load.source_id, str), busyMs: optional(load.busy_worker_ms, integer),
      provisionedMs: optional(load.provisioned_worker_ms, integer),
    },
  };
}

function candidate(value: unknown) {
  const item = record(value);
  const runtime = record(item.runtime_configuration);
  return {
    id: str(item.id),
    runtime: {
      id: str(runtime.id),
      name: member(runtime.environment, runtimeEnvironments),
      version: integer(runtime.version), region: str(runtime.region),
      cpuUnits: optional(runtime.cpu_units, integer), memoryMiB: integer(runtime.memory_mib),
    },
    eligible: bool(item.eligible),
    exclusionReason: optional(item.exclusion_reason, str),
    predictedMs: optional(item.predicted_ms, integer),
    predictedCost: optional(item.predicted_cost, decimal),
    costModel: optional(item.cost_model, costModel),
    evidence: str(item.evidence_level),
    uncertainty: optional(item.uncertainty_note, str),
    observationId: optional(item.observation_id, str),
    sampleCount: integer(item.sample_count),
    workerCapacity: optional(item.worker_capacity, workerCapacity),
  };
}

function decision(value: unknown) {
  const item = record(value);
  const candidates = list(item.candidates, candidate);
  const selectedId = optional(item.selected_candidate_id, str);
  const selected = selectedId === null ? null : candidates.find(option => option.id === selectedId);
  if (selected === undefined) invalid();
  return {
    id: str(item.id), executionId: str(item.execution_id),
    planNumber: integer(item.attempt), inputId: str(item.input_upload_id),
    policy: version(item.policy_version), selected,
    fallback: bool(item.is_fallback), explanation: str(item.explanation),
    sealedAt: optional(item.sealed_at, timestamp), candidates,
  };
}

function attempt(value: unknown) {
  const item = record(value);
  const measured = optional(item.measurements, record);
  return {
    id: str(item.id), number: integer(item.attempt_number),
    decisionId: optional(item.selection_decision_id, str),
    status: member(item.status, attemptStates),
    queuedAt: timestamp(item.queued_at), startedAt: optional(item.started_at, timestamp),
    finishedAt: optional(item.finished_at, timestamp),
    errorCode: optional(item.error_code, str),
    safeMessage: optional(item.safe_error_message, str),
    input: upload(item.input), output: optional(item.output, upload),
    measurements: measured && {
      processingMs: optional(measured.processing_ms, integer),
      cpuSeconds: optional(measured.actual_cpu_seconds, coordinate),
      peakBytes: optional(measured.peak_memory_bytes, integer),
      billedMs: optional(measured.billed_ms, integer),
      modeledCost: optional(measured.modeled_cost, decimal),
      costModel: optional(measured.cost_model, costModel),
      unavailableReason: optional(measured.unavailable_reason, str),
    },
  };
}

export function decodeNodeDetails(value: unknown) {
  const item = record(value);
  const operation = record(item.operation);
  const executionId = str(item.execution_id);
  const decisions = list(item.decisions, decision);
  if (decisions.some(choice => choice.executionId !== executionId)) invalid();
  return {
    runId: str(item.run_id), nodeId: str(item.node_id), executionId,
    status: member(item.status, nodeStates), reason: optional(item.status_reason, str),
    operation: { code: str(operation.code), version: integer(operation.version), rules: record(operation.parameters) },
    decisions, attempts: list(item.attempts, attempt),
  };
}

export function isTerminal(status: string) {
  return status === 'SUCCEEDED' || status === 'FAILED' || status === mockCancelledStatus;
}

export type RunSnapshot = ReturnType<typeof decodeRunSnapshot>;
export type NodeDetails = ReturnType<typeof decodeNodeDetails>;
export type RunArtifact = ReturnType<typeof artifact>;
