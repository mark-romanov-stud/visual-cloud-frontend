import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../../api';
import { claimJournal, readJournal, retireJournal } from '../../shared/recovery/journal';
import { findRun, postRun, priorities, type RunIntent, type UploadedFile } from '../api';
import { apiProblem, type Recovery, type RunState, type UploadState } from '../model';
import { useRetryAfter } from '../../shared/recovery/retry-after';
import { retryAfterSeconds } from '../../auth/mail-validation';

interface RunRecoveryOptions {
  ownerId: string;
  versionId: string;
  upload: UploadState;
  navigate: (path: string) => void;
  openAcceptedRun: (id: string) => void;
  refreshForecast: (file: UploadedFile) => Promise<void>;
  clearUpload: () => void;
  resetForecast: () => void;
}

type LaunchMode = Recovery | 'new';

function decodeIntent(value: unknown, versionId: string): RunIntent | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  if (data.workflow_version_id !== versionId
      || typeof data.request_key !== 'string' || !/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(data.request_key)
      || typeof data.input_upload_id !== 'string' || !data.input_upload_id
      || typeof data.forecast_id !== 'string' || !data.forecast_id
      || !priorities.some(priority => priority === data.priority)) return null;
  return {
    workflow_version_id: versionId,
    input_upload_id: data.input_upload_id,
    priority: data.priority as RunIntent['priority'],
    forecast_id: data.forecast_id,
    request_key: data.request_key,
  };
}

const storageProblem = {
  message: 'Run recovery storage is unavailable or invalid. A new run is blocked to prevent duplicate execution. Restore browser storage or contact support before running again.',
};

function pending(intent: RunIntent): RunState {
  return { kind: 'uncertain', intent, recovery: 'lookup',
    problem: { message: 'A previous run request may have been accepted. Check its status before starting another run.' } };
}

function definitiveRejection(error: unknown): error is ApiError {
  if (!(error instanceof ApiError)) return false;
  // Authentication, transport and key conflicts cannot establish the disposition
  // of a previously submitted request.
  return (error.status === 409 && error.code === 'FORECAST_STALE')
    || (error.status === 400 && error.code === 'INVALID_REQUEST')
    || (error.status === 404 && error.code === 'RESOURCE_UNAVAILABLE')
    || (error.status === 410 && ['UPLOAD_EXPIRED', 'UPLOAD_DELETED'].includes(error.code))
    || (error.status === 422 && ['NO_ELIGIBLE_RUNTIME', 'FORECAST_UNAVAILABLE', 'INPUT_INVALID', 'INPUT_KIND_MISMATCH', 'GRAPH_INVALID'].includes(error.code));
}

export function useRunRecovery({ ownerId, versionId, upload, navigate, openAcceptedRun, refreshForecast, clearUpload, resetForecast }: RunRecoveryOptions) {
  const decode = (value: unknown) => decodeIntent(value, versionId);
  const read = () => readJournal(ownerId, 'run-start', versionId, decode);
  const [run, setRun] = useState<RunState>(() => {
    const receipt = read();
    return receipt.kind === 'pending' ? pending(receipt.value)
      : receipt.kind === 'unavailable' ? { kind: 'blocked', problem: storageProblem } : { kind: 'idle' };
  });
  const [notice, setNotice] = useState('');
  const controllerRef = useRef<AbortController | null>(null);
  const checkOnlyKeyRef = useRef<string | null>(null);
  const retry = useRetryAfter(retryAfterSeconds);

  useEffect(() => () => controllerRef.current?.abort(), []);

  function retire(intent: RunIntent) {
    return retireJournal(ownerId, 'run-start', versionId, decode, value => value.request_key === intent.request_key);
  }

  function showChangedReceipt(receipt: ReturnType<typeof read>) {
    if (receipt.kind === 'pending') {
      setRun(pending(receipt.value));
      setNotice('A different run request is now pending. Check its status explicitly before starting another run.');
    } else if (receipt.kind === 'empty') {
      setRun({ kind: 'idle' });
      setNotice('The previous run is no longer pending. Review the workflow history before creating a new run.');
    } else {
      setRun({ kind: 'blocked', problem: storageProblem });
    }
  }

  async function launch(requested: RunIntent, mode: LaunchMode) {
    if (controllerRef.current || retry.isBlocked()) return;
    const receipt = read();
    if (receipt.kind === 'unavailable') {
      setRun({ kind: 'blocked', problem: storageProblem });
      return;
    }
    const recovering = receipt.kind === 'pending';
    const intent = recovering ? receipt.value : requested;
    // A stale control may not attach a different tab's newer intent to the
    // action the user just confirmed. First surface the current receipt, then
    // require explicit reconciliation of that exact intent.
    if ((recovering && (mode === 'new' || requested.request_key !== intent.request_key))
        || (!recovering && mode !== 'new')) {
      showChangedReceipt(receipt);
      return;
    }
    const controller = new AbortController();
    controllerRef.current = controller;
    const { signal } = controller;

    async function complete(runId: string, fromLookup: boolean) {
      if (signal.aborted) return;
      const retired = await retire(intent);
      if (signal.aborted) return;
      if (!retired) {
        setRun({ kind: 'blocked', problem: storageProblem });
        return;
      }
      if (fromLookup) navigate(`/runs/${encodeURIComponent(runId)}`);
      else openAcceptedRun(runId);
    }

    async function lookup(retryIfMissing: boolean): Promise<boolean> {
      if (signal.aborted) return false;
      setRun({ kind: 'looking-up' });
      try {
        await complete(await findRun(intent, signal), true);
        return false;
      } catch (error) {
        if (signal.aborted) return false;
        const retryAt = retry.pause(error);
        const missing = error instanceof ApiError && error.status === 404 && error.code === 'RESOURCE_UNAVAILABLE';
        const canRetry = missing && checkOnlyKeyRef.current !== intent.request_key;
        if (canRetry && retryIfMissing) return true;
        setRun({
          kind: 'uncertain', intent, recovery: canRetry ? 'send' : 'lookup',
          problem: missing
            ? { message: canRetry
              ? 'Run was not confirmed. Retry the same request to continue.'
              : 'The retry was rejected, but the original request may still succeed. Check run status again before starting another run.' }
            : { ...apiProblem(error, 'Run confirmation is unavailable. Check again before retrying.'), retryAt },
        });
        return false;
      }
    }

    try {
      if (recovering) {
        // Only a deliberate retry of this exact receipt may resend after a fresh
        // request-key lookup says missing. A new confirmation can only look up.
        if (!await lookup(mode === 'send' && requested.request_key === intent.request_key)) return;
        const latest = read();
        if (latest.kind !== 'pending' || latest.value.request_key !== intent.request_key) {
          showChangedReceipt(latest);
          return;
        }
      } else {
        // The confirmation freezes the submitted settings even if an existing
        // cross-tab lock delays our journal claim.
        setNotice('');
        setRun({ kind: 'claiming' });
        // Persist the immutable intent before making any network request.
        const claimed = await claimJournal(ownerId, 'run-start', versionId, intent);
        if (signal.aborted) return;
        if (!claimed) {
          const competing = read();
          setRun(competing.kind === 'pending' ? pending(competing.value)
            : { kind: 'blocked', problem: storageProblem });
          return;
        }
        checkOnlyKeyRef.current = null;
      }
      if (signal.aborted) return;
      setNotice('');
      setRun({ kind: 'sending' });
      try {
        await complete(await postRun(intent, signal), false);
      } catch (error) {
        if (signal.aborted) return;
        const retryAt = retry.pause(error);
        if (retryAt !== undefined) {
          // A pre-lock rejection of a recovery POST cannot settle the
          // original request. Preserve the existing check-only fence.
          if (recovering) checkOnlyKeyRef.current = intent.request_key;
          setRun({ kind: 'uncertain', intent, recovery: 'lookup',
            problem: { ...apiProblem(error, 'Run confirmation is unavailable. Check again before retrying.'), retryAt } });
          return;
        }
        // A stale forecast can no longer advise the user, including while an
        // earlier ambiguous run intent is still being reconciled.
        if (error instanceof ApiError && error.status === 409 && error.code === 'FORECAST_STALE') resetForecast();
        if (recovering || !definitiveRejection(error)) {
          // A rejection of a recovery POST is not a rejection of the original
          // POST. It may have passed validation and still be committing while
          // the retry fails before reaching the server’s idempotency lock.
          // Preserve the receipt and reconcile, even for an otherwise
          // definitive 4xx. A missing lookup immediately afterward cannot
          // prove the original will not commit.
          if (recovering && error instanceof ApiError && error.status >= 400 && error.status < 500) {
            checkOnlyKeyRef.current = intent.request_key;
          }
          await lookup(false);
        } else {
          const retired = await retire(intent);
          if (signal.aborted) return;
          if (!retired) {
            setRun({ kind: 'blocked', problem: storageProblem });
          } else if (error.code === 'FORECAST_STALE' && upload.kind === 'ready') {
            setRun({ kind: 'idle' });
            setNotice('The forecast changed. Review the refreshed estimates and confirm Run again.');
            void refreshForecast(upload.file);
          } else {
            if (error.status === 410 || error.status === 404) {
              clearUpload();
              resetForecast();
            }
            setRun({ kind: 'failed', problem: error.status === 404 || error.status === 410
              ? { message: 'The input or workflow is unavailable. Choose a new input before running again.' }
              : apiProblem(error, 'The workflow could not run.') });
          }
        }
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  }

  function resetRun() {
    const receipt = read();
    setRun(receipt.kind === 'pending' ? pending(receipt.value)
      : receipt.kind === 'unavailable' ? { kind: 'blocked', problem: storageProblem } : { kind: 'idle' });
    setNotice('');
  }

  function isRunInFlight() { return Boolean(controllerRef.current); }

  return { run, notice, setNotice, launch, resetRun, isRunInFlight };
}
