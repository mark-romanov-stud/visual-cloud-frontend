import { useEffect, useRef, useState } from 'react';
import { requestForecast, type UploadedFile } from '../api';
import { apiProblem, type ForecastState } from '../model';

export function useLaunchForecast(versionId: string, updateClock: (time: number) => void) {
  const [forecast, setForecast] = useState<ForecastState>({ kind: 'empty' });
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  async function refreshForecast(file: UploadedFile) {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setForecast({ kind: 'loading' });
    try {
      const result = await requestForecast(versionId, file.id, controller.signal);
      if (!controller.signal.aborted) {
        updateClock(Date.now());
        setForecast({ kind: 'ready', forecast: result });
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setForecast({ kind: 'failed', problem: apiProblem(error, 'Could not load workflow estimates.') });
      }
    }
  }

  function resetForecast() {
    controllerRef.current?.abort();
    setForecast({ kind: 'empty' });
  }

  return { forecast, refreshForecast, resetForecast };
}
