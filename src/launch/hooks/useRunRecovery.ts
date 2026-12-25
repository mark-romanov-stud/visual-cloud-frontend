import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../../api';
import { findRun, postRun, type RunIntent, type UploadedFile } from '../api';
import { ambiguous, apiProblem, type Recovery, type RunState, type UploadState } from '../model';

interface RunRecoveryOptions {
  upload: UploadState;
  navigate: (path: string) => void;
  openAcceptedRun: (id: string) => void;
  refreshForecast: (file: UploadedFile) => Promise<void>;
  clearUpload: () => void;
  resetForecast: () => void;
}

export function useRunRecovery({ upload, navigate, openAcceptedRun, refreshForecast, clearUpload, resetForecast }: RunRecoveryOptions) {
  const [run, setRun] = useState<RunState>({ kind: 'idle' });
  const [notice, setNotice] = useState('');
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  async function launch(intent: RunIntent, mode: Recovery) {
    if (controllerRef.current) return;
    const controller = new AbortController();
    controllerRef.current = controller;
    const { signal } = controller;
    const complete = (runId: string) => {
      if (!signal.aborted) navigate(`/runs/${encodeURIComponent(runId)}`);
    };
    const lookup = async () => {
      if (signal.aborted) return;
      setRun({ kind: 'looking-up' });
      try {
        complete(await findRun(intent, signal));
      } catch (error) {
        if (signal.aborted) return;
        const missing = error instanceof ApiError && error.status === 404;
        setRun({
          kind: 'uncertain', intent, recovery: missing ? 'send' : 'lookup',
          problem: missing
            ? { message: 'Run was not confirmed. Retry the same request to continue.' }
            : apiProblem(error, 'Run confirmation is unavailable. Check again before retrying.'),
        });
      }
    };
    try {
      if (mode === 'lookup') {
        await lookup();
        return;
      }
      setNotice('');
      setRun({ kind: 'sending' });
      try {
        const runId = await postRun(intent, signal);
        if (!signal.aborted) openAcceptedRun(runId);
      } catch (error) {
        if (signal.aborted) return;
        if (ambiguous(error)) {
          await lookup();
        } else if (error instanceof ApiError && error.code === 'FORECAST_STALE' && upload.kind === 'ready') {
          setRun({ kind: 'idle' });
          setNotice('The forecast changed. Review the refreshed estimates and confirm Run again.');
          void refreshForecast(upload.file);
        } else {
          const fileUnavailable = error instanceof ApiError && error.status === 410;
          if (fileUnavailable) {
            clearUpload();
            resetForecast();
          }
          setRun({ kind: 'failed', problem: apiProblem(error, 'The workflow could not run.') });
        }
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  }

  function resetRun() {
    setRun({ kind: 'idle' });
    setNotice('');
  }

  function isRunInFlight() { return Boolean(controllerRef.current); }

  return { run, notice, setNotice, launch, resetRun, isRunInFlight };
}
