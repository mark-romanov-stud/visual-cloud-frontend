import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../../api';
import { fileServerClock } from '../../api/server-clock';
import { validFileExtension, type InputCapabilities, type InputKind } from '../../contracts/capabilities';
import { findUpload, uploadInput, type UploadedFile, type UploadIntent } from '../api';
import { ambiguous, apiProblem, eligibleAfter, fileLimitLabel, type Recovery, type UploadState } from '../model';
import { useRetryAfter } from '../../shared/recovery/retry-after';
import { retryAfterSeconds } from '../../auth/mail-validation';

export function useUploadRecovery(updateClock: (time: number) => void, refreshForecast: (file: UploadedFile) => Promise<void>) {
  const [upload, setUpload] = useState<UploadState>({ kind: 'empty' });
  const controllerRef = useRef<AbortController | null>(null);
  const retry = useRetryAfter(retryAfterSeconds);
  const throttledProblem = useRef<ReturnType<typeof apiProblem> | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  function abortUpload() { controllerRef.current?.abort(); }

  async function transfer(intent: UploadIntent, mode: Recovery) {
    if (retry.isBlocked()) return;
    abortUpload();
    const controller = new AbortController();
    controllerRef.current = controller;
    const { signal } = controller;
    const sourceJson = intent.kind === 'CSV' && /\.json$/i.test(intent.file.name);
    const complete = (file: UploadedFile) => {
      if (signal.aborted) return;
      const serverNow = fileServerClock.now();
      updateClock(serverNow ?? Date.now());
      setUpload({ kind: 'ready', file, convertedFromJson: sourceJson });
      if (serverNow === null || eligibleAfter(file.expiresAt, serverNow)) void refreshForecast(file);
    };
    const lookup = async () => {
      if (signal.aborted) return;
      setUpload({ kind: 'looking-up', intent });
      try {
        complete(await findUpload(intent, signal));
      } catch (error) {
        if (signal.aborted) return;
        const retryAt = retry.pause(error);
        const problem = { ...apiProblem(error, 'Upload confirmation is unavailable. Check again before retrying.'), retryAt };
        if (retryAt !== undefined) throttledProblem.current = problem;
        if (error instanceof ApiError && error.status === 410) {
          setUpload({ kind: 'failed', intent, problem: { message: 'This upload has expired. Choose another file to run.' } });
        } else if (error instanceof ApiError && error.status === 404) {
          setUpload({
            kind: 'failed', intent, recovery: 'send',
            problem: { message: 'Upload was not confirmed. Retry this upload to continue.' },
          });
        } else {
          setUpload({
            kind: 'failed', intent, recovery: 'lookup',
            problem,
          });
        }
      }
    };
    if (mode === 'lookup') {
      await lookup();
      return;
    }
    setUpload({ kind: 'uploading', intent, percent: null });
    try {
      complete(await uploadInput(intent, signal, (sent, total) => {
        if (signal.aborted) return;
        if (total !== null && total > 0 && sent >= total) setUpload({ kind: 'checking', intent });
        else setUpload({
          kind: 'uploading', intent,
          percent: total !== null && total > 0 ? Math.floor(sent * 100 / total) : null,
        });
      }));
    } catch (error) {
      if (signal.aborted) return;
      const retryAt = retry.pause(error);
      if (retryAt !== undefined) {
        const problem = { ...apiProblem(error, 'Upload confirmation is unavailable. Check again before retrying.'), retryAt };
        throttledProblem.current = problem;
        setUpload({ kind: 'failed', intent, recovery: 'lookup', problem });
        return;
      }
      if (ambiguous(error)) await lookup();
      else {
        const problem = error instanceof ApiError && error.status === 410
          ? { message: 'This upload has expired. Choose another file to run.' }
          : apiProblem(error, intent.kind === 'IMAGE' ? 'The image could not be uploaded.' : sourceJson ? 'The JSON could not be converted to CSV.' : 'The CSV could not be uploaded.');
        if (sourceJson && error instanceof ApiError && error.status === 413) {
          problem.message = 'The JSON file or the converted CSV exceeds the upload limit. Choose a smaller file.';
        }
        setUpload({ kind: 'failed', intent, problem });
      }
    }
  }

  function chooseUpload(file: File, kind: InputKind, capabilities: InputCapabilities) {
    const intent = { key: crypto.randomUUID(), file, kind };
    if (!validFileExtension(file.name, kind, capabilities.imageFormats, capabilities.jsonToCsv) || file.size > capabilities.maxUploadBytes) {
      setUpload({
        kind: 'failed', intent,
        problem: { message: file.size > capabilities.maxUploadBytes
          ? `Choose ${kind === 'CSV' ? capabilities.jsonToCsv ? 'a CSV or JSON file' : 'a CSV' : 'an image'} up to ${fileLimitLabel(capabilities.maxUploadBytes)}, inclusive.`
          : kind === 'CSV' ? capabilities.jsonToCsv ? 'Choose a file with the .csv or .json extension.' : 'Choose a file with the .csv extension.'
            : `This workflow requires a ${capabilities.imageFormats.join(' or ')} image.` },
      });
      return;
    }
    if (retry.isBlocked()) {
      if (throttledProblem.current) setUpload({ kind: 'failed', intent, recovery: 'send', problem: throttledProblem.current });
      return;
    }
    void transfer(intent, 'send');
  }

  function stopWaiting(intent: UploadIntent) {
    abortUpload();
    setUpload({ kind: 'failed', intent, recovery: 'lookup',
      problem: { message: 'Upload interrupted. Check whether the file was received before retrying.' } });
  }

  function clearUpload() { setUpload({ kind: 'empty' }); }

  return { upload, abortUpload, chooseUpload, transfer, stopWaiting, clearUpload };
}
