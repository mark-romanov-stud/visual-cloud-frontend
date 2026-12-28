import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import { fileServerClock } from '../api/server-clock';
import { useFileRetention } from '../retention/use-file-retention';
import type { RunUpload } from './model';
import { decodePreview, fileAction, PreviewDataError, type CsvPreview } from './preview-model';
import { retryAfterMessage, useRetryAfter } from '../shared/recovery/retry-after';
import { retryAfterSeconds } from '../auth/mail-validation';

export type PreviewView = { kind: 'loading' } | { kind: 'csv'; value: CsvPreview }
  | { kind: 'image'; url: string; width: number; height: number };

function unavailableLabel(file: RunUpload, expired = false) {
  return file.unavailableReason === 'UPLOAD_EXPIRED' ||
    file.previewMetadata.state === 'EXPIRED' || expired || (file.expiresAt !== null && fileServerClock.now() !== null && Date.parse(file.expiresAt) <= fileServerClock.now()!) ? 'File expired.' : 'File unavailable.';
}

function previewAllowed(file: RunUpload) {
  const action = fileAction(file.previewMetadata, fileServerClock.now());
  return action === 'preview-csv' || action === 'preview-image';
}

function revoked(error: unknown): error is ApiError {
  return error instanceof ApiError && [401, 403, 404, 410].includes(error.status);
}

/** Owns both actions for one immutable upload key. No preview bytes are fetched
 * unless the user opens a preview and the latest metadata permits it. */
export function useFileActions(file: RunUpload, onUnavailable?: () => void) {
  const retry = useRetryAfter(retryAfterSeconds);
  const retention = useFileRetention(file.id, file.expiresAt === null ? null : Date.parse(file.expiresAt), file.canDownload);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<PreviewView | null>(null);
  const [previewDisabled, setPreviewDisabled] = useState(false);
  const downloadRequest = useRef<AbortController | null>(null);
  const previewRequest = useRef<AbortController | null>(null);
  const imageUrl = useRef<string | null>(null);
  const revokedRef = useRef(false);
  const latest = useRef({ file, onUnavailable });
  const action = retention.unavailable ? 'unavailable' : fileAction(file.previewMetadata, fileServerClock.now());
  const previousAction = useRef(action);
  const revision = JSON.stringify(file.previewMetadata);
  const previousRevision = useRef(revision);

  const clearPreviewResources = useCallback(() => {
    previewRequest.current?.abort();
    previewRequest.current = null;
    if (imageUrl.current) URL.revokeObjectURL(imageUrl.current);
    imageUrl.current = null;
  }, []);
  const closePreview = useCallback(() => {
    clearPreviewResources();
    setPreview(null);
  }, [clearPreviewResources]);

  const markUnavailable = useCallback((reason: string, refresh = true) => {
    if (revokedRef.current) return;
    revokedRef.current = true;
    downloadRequest.current?.abort();
    downloadRequest.current = null;
    setBusy(false);
    closePreview();
    setFailure(null);
    setUnavailable(reason);
    if (refresh) latest.current.onUnavailable?.();
  }, [closePreview]);

  useLayoutEffect(() => {
    latest.current = { file, onUnavailable };
    if (previousAction.current !== 'unavailable' && action === 'unavailable') {
      markUnavailable(unavailableLabel(file, retention.expired));
    } else if (previousRevision.current !== revision) {
      // The preview was tied to the prior metadata. Never keep displaying it
      // following a replacement/availability change in a new run snapshot.
      closePreview();
    }
    previousAction.current = action;
    previousRevision.current = revision;
  }, [file, onUnavailable, action, revision, markUnavailable, closePreview, retention.expired]);


  useLayoutEffect(() => () => {
    downloadRequest.current?.abort();
    clearPreviewResources();
  }, [clearPreviewResources]);

  function handleRevocation(error: ApiError) {
    // The existing API client invalidates the session on AUTH_REQUIRED (401).
    // Do not immediately launch another request with an invalid session.
    markUnavailable(error.status === 401 ? 'Sign in to continue.'
      : (error.code === 'UPLOAD_EXPIRED' || error.status === 410) ? 'File expired.' : 'File unavailable.', error.status !== 401);
  }

  async function download() {
    if (downloadRequest.current || previewRequest.current || revokedRef.current || retry.isBlocked()) return;
    const requested = latest.current.file;
    if (fileAction(requested.previewMetadata, fileServerClock.now()) === 'unavailable') {
      markUnavailable(unavailableLabel(requested));
      return;
    }
    const controller = new AbortController();
    downloadRequest.current = controller;
    setFailure(null);
    setBusy(true);
    try {
      const blob = await api.download(`/uploads/${encodeURIComponent(requested.id)}/download`, controller.signal);
      if (controller.signal.aborted) return;
      if (fileAction(latest.current.file.previewMetadata, fileServerClock.now()) === 'unavailable') {
        markUnavailable(unavailableLabel(latest.current.file));
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = requested.name;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (revoked(error)) handleRevocation(error);
      else setFailure('Download interrupted. Try again.' + retryAfterMessage(retry.pause(error)));
    } finally {
      if (downloadRequest.current === controller) downloadRequest.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function openPreview() {
    if (previewRequest.current || downloadRequest.current || revokedRef.current || previewDisabled || retry.isBlocked()) return;
    const requested = latest.current.file;
    if (fileAction(requested.previewMetadata, fileServerClock.now()) === 'unavailable') {
      markUnavailable(unavailableLabel(requested));
      return;
    }
    if (!previewAllowed(requested) || requested.previewMetadata.size_bytes === null) return;
    const controller = new AbortController();
    previewRequest.current = controller;
    setFailure(null);
    setPreview({ kind: 'loading' });
    try {
      const blob = await api.download(`/uploads/${encodeURIComponent(requested.id)}/download`, controller.signal,
        requested.previewMetadata.size_bytes);
      controller.signal.throwIfAborted();
      if (!previewAllowed(latest.current.file)) {
        if (fileAction(latest.current.file.previewMetadata, fileServerClock.now()) === 'unavailable') markUnavailable(unavailableLabel(latest.current.file));
        else closePreview();
        return;
      }
      const payload = await decodePreview(blob, requested.previewMetadata, controller.signal, fileServerClock.now());
      // Decode (including raster inspection) may have taken time. Recheck
      // expiry and availability again before publishing any visible content.
      controller.signal.throwIfAborted();
      if (!previewAllowed(latest.current.file)) {
        if (fileAction(latest.current.file.previewMetadata, fileServerClock.now()) === 'unavailable') markUnavailable(unavailableLabel(latest.current.file));
        else closePreview();
        return;
      }
      if (payload.kind === 'csv') setPreview(payload);
      else {
        const url = URL.createObjectURL(payload.blob);
        imageUrl.current = url;
        setPreview({ kind: 'image', url, width: payload.width, height: payload.height });
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      if (revoked(error)) handleRevocation(error);
      else {
        closePreview();
        if (error instanceof PreviewDataError || (error instanceof ApiError && error.code === 'DOWNLOAD_SIZE_LIMIT')) {
          setPreviewDisabled(true);
          setFailure('Preview is unavailable for this file. You can still download it.');
        } else setFailure('Preview interrupted. Try again.' + retryAfterMessage(retry.pause(error)));
      }
    } finally {
      if (previewRequest.current === controller) previewRequest.current = null;
    }
  }

  const unavailableReason = unavailable ?? (action === 'unavailable' ? unavailableLabel(file, retention.expired) : null);
  const canPreview = unavailableReason === null && !previewDisabled && (action === 'preview-csv' || action === 'preview-image');
  return { unavailableReason, failure, busy, retryBlocked: retry.blocked, canPreview, preview: canPreview ? preview : null,
    download, openPreview, closePreview };
}
