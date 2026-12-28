import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../../api';
import { fileServerClock } from '../../api/server-clock';
import { requestForecast, type UploadedFile } from '../api';
import { apiProblem, type ForecastState } from '../model';
import { useRetryAfter } from '../../shared/recovery/retry-after';
import { retryAfterSeconds } from '../../auth/mail-validation';

export function useLaunchForecast(versionId: string, updateClock: (time: number) => void) {
  const [unavailableInputId, setUnavailableInputId] = useState<string | null>(null);
  const [forecast, setForecast] = useState<ForecastState>({ kind: 'empty' });
  const controllerRef = useRef<AbortController | null>(null);
  const retry = useRetryAfter(retryAfterSeconds);
  const throttledProblem = useRef<ReturnType<typeof apiProblem> | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  async function refreshForecast(file: UploadedFile) {
    if (retry.isBlocked()) {
      if (throttledProblem.current) setForecast({ kind: 'failed', problem: throttledProblem.current });
      return;
    }
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setUnavailableInputId(null);
    setForecast({ kind: 'loading' });
    try {
      const result = await requestForecast(versionId, file.id, controller.signal);
      if (!controller.signal.aborted) {
        updateClock(fileServerClock.now() ?? Date.now());
        setForecast({ kind: 'ready', forecast: result });
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        if (error instanceof ApiError && (error.status === 404 || error.status === 410)) setUnavailableInputId(file.id);
        const retryAt = retry.pause(error);
        const problem = { ...apiProblem(error, 'Could not load workflow estimates.'), retryAt };
        if (retryAt !== undefined) throttledProblem.current = problem;
        setForecast({ kind: 'failed', problem });
      }
    }
  }

  function resetForecast() {
    controllerRef.current?.abort();
    setUnavailableInputId(null);
    setForecast({ kind: 'empty' });
  }

  return { forecast, refreshForecast, resetForecast, unavailableInputId };
}
