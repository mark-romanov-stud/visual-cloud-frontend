import { useEffect, useEffectEvent, useState } from 'react';
import type { InputCapabilities } from '../../contracts/capabilities';
import type { Priority } from '../api';
import { takeLaunchFile } from '../file-picker';
import { eligibleAfter } from '../model';
import { useSavedWorkflow } from './useSavedWorkflow';
import { useLaunchForecast } from './useLaunchForecast';
import { useUploadRecovery } from './useUploadRecovery';
import { useRunRecovery } from './useRunRecovery';

export interface LaunchOptions {
  ownerId: string;
  workflowId: string;
  versionId: string;
  navigate: (path: string) => void;
  openAcceptedRun: (id: string) => void;
  capabilities: InputCapabilities;
}

export function useLaunchController({ ownerId, workflowId, versionId, navigate, openAcceptedRun, capabilities }: LaunchOptions) {
  const { workflow, retryWorkflow } = useSavedWorkflow(workflowId, versionId, capabilities);
  const [priority, setPriority] = useState<Priority>('BALANCED');
  const [clock, setClock] = useState(Date.now);
  const { forecast, refreshForecast, resetForecast } = useLaunchForecast(versionId, setClock);
  const { upload, abortUpload, chooseUpload, transfer, stopWaiting, clearUpload } = useUploadRecovery(setClock, refreshForecast);
  const { run, notice, setNotice, launch, resetRun, isRunInFlight } = useRunRecovery({
    ownerId, versionId, upload, navigate, openAcceptedRun, refreshForecast, clearUpload, resetForecast,
  });

  const fileExpiry = upload.kind === 'ready' ? upload.file.expiresAt : null;
  const forecastExpiry = forecast.kind === 'ready' ? forecast.forecast.expiresAt : null;
  useEffect(() => {
    const next = [forecastExpiry, fileExpiry]
      .filter((deadline): deadline is number => deadline !== null && deadline > clock);
    if (next.length === 0) return;
    const timeout = window.setTimeout(() => setClock(Date.now()), Math.min(
      Math.min(...next) - Date.now() + 1,
      2_147_483_647,
    ));
    return () => window.clearTimeout(timeout);
  }, [clock, fileExpiry, forecastExpiry]);

  function chooseFile(file: File) {
    if (workflow.kind !== 'loaded' || locked || isRunInFlight()) return;
    abortUpload();
    resetForecast();
    resetRun();
    chooseUpload(file, workflow.inputKind, capabilities);
  }

  function removeFile() {
    // Removing a file only detaches it from this launch: server retention still
    // governs any already-accepted upload. Abort pending UI work before reset.
    if (locked || isRunInFlight()) return;
    abortUpload();
    resetForecast();
    resetRun();
    clearUpload();
  }

  // Consume the retained file only when this saved version opens. The event reads
  // the latest handler without making upload/forecast state re-run this effect.
  const chooseRetainedFile = useEffectEvent(chooseFile);
  useEffect(() => {
    if (workflow.kind !== 'loaded') return;
    const file = takeLaunchFile(workflowId, versionId);
    if (file) chooseRetainedFile(file);
  }, [workflow, workflowId, versionId]);

  const readyFile = upload.kind === 'ready' && eligibleAfter(upload.file.expiresAt, clock) ? upload.file : null;
  const forecastResult = forecast.kind === 'ready' ? forecast.forecast : null;
  const currentForecast = forecastResult && readyFile
    && forecastResult.versionId === versionId && forecastResult.inputId === readyFile.id
    && eligibleAfter(forecastResult.expiresAt, clock) ? forecastResult : null;
  const alternative = currentForecast?.alternatives.find((item) => item.priority === priority);
  const locked = run.kind === 'claiming' || run.kind === 'sending' || run.kind === 'looking-up' || run.kind === 'uncertain' || run.kind === 'blocked';
  const canRun = workflow.kind === 'loaded' && Boolean(alternative?.allowed) && !locked;

  function confirmRun() {
    if (!canRun || !readyFile || !currentForecast) return;
    if (!eligibleAfter(readyFile.expiresAt, Date.now())) {
      setClock(Date.now());
      return;
    }
    if (!eligibleAfter(currentForecast.expiresAt, Date.now())) {
      setNotice('The forecast expired. Review the refreshed estimates and confirm Run again.');
      void refreshForecast(readyFile);
      return;
    }
    void launch({
      workflow_version_id: versionId,
      input_upload_id: readyFile.id,
      priority,
      forecast_id: currentForecast.id,
      request_key: crypto.randomUUID(),
    }, 'new');
  }

  return {
    workflow, retryWorkflow, upload, chooseFile, removeFile, transfer, stopWaiting, isRunInFlight,
    readyFile, forecast, forecastResult, currentForecast, alternative, refreshForecast,
    priority, setPriority, locked, canRun, confirmRun, notice, run, launch,
  };
}

export type LaunchController = ReturnType<typeof useLaunchController>;
