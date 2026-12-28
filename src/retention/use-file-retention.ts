import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { api, ApiError, record } from '../api';
import { fileServerClock } from '../api/server-clock';

export type RetentionStatus = 'available' | 'expired' | 'unavailable' | 'unknown';

export function useServerClockRevision() {
  return useSyncExternalStore(fileServerClock.subscribe, fileServerClock.getRevision);
}

export async function readAvailability(id: string, signal?: AbortSignal): Promise<RetentionStatus> {
  try {
    return await api.request('uploads', `/uploads/${encodeURIComponent(id)}`, value => {
      const file = record(value), availability = record(file.availability);
      if (file.id !== id || typeof file.state !== 'string' || typeof availability.can_download !== 'boolean') {
        throw new Error('Invalid upload availability.');
      }
      if (file.state === 'EXPIRED' || availability.reason === 'UPLOAD_EXPIRED') return 'expired' as const;
      return file.state === 'COMPLETE' && availability.can_download ? 'available' as const : 'unavailable' as const;
    }, { signal, cache: 'no-store', timeoutMs: 10_000 });
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error instanceof ApiError) {
      if (error.status === 410) return 'expired';
      if ([401, 403, 404].includes(error.status)) return 'unavailable';
    }
    return 'unknown';
  }
}

/** Schedule against the service sample. With old servers without a clock
 * header, local time is only a wake-up hint: metadata/HTTP decides access.
 * Once the immutable upload expires, no stale metadata may revive it. */
export function useFileRetention(id: string | null, expiry: number | null, available = true) {
  const clockRevision = useServerClockRevision();
  const [, tick] = useState(0);
  const [disposition, setDisposition] = useState<{ id: string; status: RetentionStatus } | null>(null);
  const dispositionRef = useRef(disposition);
  const active = useRef<{ id: string | null; expiry: number | null; available: boolean }>({ id, expiry, available });
  const request = useRef<{ id: string; controller: AbortController; promise: Promise<RetentionStatus> } | null>(null);
  const checkedBoundary = useRef('');
  const checkedAt = useRef(-Infinity);
  const checkedGeneration = useRef(fileServerClock.getGeneration());
  const current = disposition?.id === id ? disposition.status : 'unknown';
  const readStatus = useCallback((): RetentionStatus => {
    const file = active.current;
    const known = dispositionRef.current;
    const estimate = fileServerClock.now();
    if (known?.id === file.id && (known.status === 'expired' || known.status === 'unavailable')) return known.status;
    if (file.expiry !== null && estimate !== null && estimate >= file.expiry) return 'expired';
    return known?.id === file.id ? known.status : 'unknown';
  }, []);
  const now = fileServerClock.now();
  const expired = current === 'expired' || (expiry !== null && now !== null && now >= expiry);
  const unavailable = expired || current === 'unavailable';

  useEffect(() => {
    active.current = { id, expiry, available };
    if (request.current && request.current.id !== id) {
      request.current.controller.abort();
      request.current = null;
    }
  }, [id, expiry, available]);

  const check = useCallback(async () => {
    const currentId = active.current.id;
    if (!currentId || !active.current.available) return 'unknown' as const;
    if (request.current?.id === currentId) return request.current.promise;
    const controller = new AbortController();
    const promise = readAvailability(currentId, controller.signal).then(status => {
      if (!controller.signal.aborted && active.current.id === currentId) {
        checkedAt.current = performance.now();
        const previous = dispositionRef.current;
        if (!(previous?.id === currentId && (previous.status === 'expired' || previous.status === 'unavailable'))) {
          dispositionRef.current = { id: currentId, status };
          setDisposition(dispositionRef.current);
        }
      }
      return status;
    }).catch(() => 'unknown' as const).finally(() => {
      if (request.current?.controller === controller) request.current = null;
    });
    request.current = { id: currentId, controller, promise };
    return promise;
  }, []);

  useEffect(() => () => request.current?.controller.abort(), []);

  useEffect(() => {
    if (!id || !available || expiry === null || current === 'unavailable') return;
    let timer: number | undefined;
    let stopped = false;
    const key = `${id}/${expiry}`;
    const restored = checkedGeneration.current !== fileServerClock.getGeneration();
    checkedGeneration.current = fileServerClock.getGeneration();
    function schedule() {
      if (stopped) return;
      const serverNow = fileServerClock.now();
      if (serverNow !== null) {
        const remaining = expiry! - serverNow;
        if (remaining <= 0) {
          if (dispositionRef.current?.id !== id || dispositionRef.current.status !== 'expired') {
            dispositionRef.current = { id: id!, status: 'expired' };
            setDisposition(dispositionRef.current);
          }
          if (checkedBoundary.current !== key) {
            checkedBoundary.current = key;
            void check();
          }
        } else timer = window.setTimeout(() => { tick(value => value + 1); schedule(); }, Math.min(remaining + 1, 2_147_483_647));
      } else if (current !== 'expired') {
        // Device time may be wildly skewed. Never disable based on it; poll
        // availability periodically, immediately at the local deadline hint.
        const wallHint = Math.max(0, expiry! - Date.now());
        const sinceCheck = performance.now() - checkedAt.current;
        const wait = Math.max(Math.min(wallHint, 30_000), 30_000 - sinceCheck, 0);
        timer = window.setTimeout(() => { void check().then(schedule); }, Number.isFinite(wait) ? wait : 0);
      }
    }
    if (restored && fileServerClock.now() === null) void check().then(schedule);
    else schedule();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [id, expiry, available, current, clockRevision, check]);

  return { expired, unavailable, check, status: current, readStatus };
}
