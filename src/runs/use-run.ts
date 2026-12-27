import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { EVENT_SOURCE_CLOSED, type RunEventSource } from '../api/transport';
import { decodeRunSnapshot, isTerminal, type RunSnapshot } from './model';

type RunRead = {
  snapshot: RunSnapshot | null;
  stale: boolean;
  error: string | null;
  correlationId: string | null;
};

const waiting: RunRead = { snapshot: null, stale: false, error: null, correlationId: null };

export function useRun(runId: string, replayFromStart: boolean) {
  const [state, setState] = useState<RunRead>(waiting);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const route = `/runs/${encodeURIComponent(runId)}`;
    const controller = new AbortController();
    const { signal } = controller;
    let stream: RunEventSource | null = null;
    let current: RunSnapshot | null = null;
    let replayFallback: RunSnapshot | null = null;
    let retryTimer: number | undefined;
    let probing = false;
    let denied = false;
    let paintFrame = 0;
    const pending: RunSnapshot[] = [];

    function clearPending() {
      window.cancelAnimationFrame(paintFrame);
      paintFrame = 0;
      pending.length = 0;
    }

    function publish(snapshot: RunSnapshot) {
      setState(previous => ({ snapshot, stale: previous.stale, error: null, correlationId: null }));
    }

    function publishNext() {
      const next = pending.shift();
      if (!next) return;
      publish(next);
      // Give React and the graph a paint opportunity before applying the next snapshot in an SSE burst.
      paintFrame = window.requestAnimationFrame(() => {
        paintFrame = window.requestAnimationFrame(() => {
          paintFrame = window.requestAnimationFrame(() => {
            paintFrame = 0;
            publishNext();
          });
        });
      });
    }

    function catchUpWhileHidden() {
      if (document.visibilityState !== 'hidden' || !pending.length || !current) return;
      clearPending();
      publish(current);
    }

    function closeStream() {
      stream?.close();
      stream = null;
      window.clearTimeout(retryTimer);
      retryTimer = undefined;
    }

    function accept(snapshot: RunSnapshot, { resync = false, replay = false } = {}) {
      if (signal.aborted || denied || snapshot.run.id !== runId) return;
      if (current && (snapshot.revision < current.revision || (!resync && snapshot.revision === current.revision))) return;
      current = snapshot;
      setState(previous => previous.stale ? { ...previous, stale: false } : previous);
      if (replay && !resync && document.visibilityState === 'visible') {
        pending.push(snapshot);
        if (!paintFrame) publishNext();
      } else {
        clearPending();
        publish(snapshot);
      }
      if (isTerminal(snapshot.run.status)) closeStream();
    }

    function handleReadFailure(error: unknown) {
      if (signal.aborted) return;
      const status = error instanceof ApiError ? error.status : null;
      const accessDenied = status === 401 || status === 403 || status === 404;
      if (accessDenied) {
        current = null;
        denied = true;
        clearPending();
        closeStream();
      }
      const message = accessDenied ? 'This run is unavailable.' : 'Could not load the run.';
      const correlationId = error instanceof ApiError ? error.correlationId || null : null;
      setState(previous => current
        ? { ...previous, stale: true }
        : { ...waiting, error: message, correlationId });
    }

    async function read() {
      return api.request('runs', route, decodeRunSnapshot, { signal }).then(snapshot => {
        if (snapshot.run.id !== runId) throw new Error('Unexpected run ID.');
        return snapshot;
      });
    }

    function scheduleReconnect() {
      if (signal.aborted || denied || retryTimer !== undefined) return;
      retryTimer = window.setTimeout(() => {
        retryTimer = undefined;
        if (!signal.aborted && !denied && (!current || !isTerminal(current.run.status))) {
          openStream(current?.revision ?? 0);
        }
      }, 1000);
    }

    async function probeAccess() {
      if (probing || denied) return;
      probing = true;
      try {
        const snapshot = await read();
        // Let SSE replay missing revisions on reconnect. The GET verifies access.
        // A run already terminal when the server closed its stream can be recovered directly.
        if (stream?.readyState === EVENT_SOURCE_CLOSED && isTerminal(snapshot.run.status)) {
          accept(snapshot);
        }
      } catch (error) {
        handleReadFailure(error);
      } finally {
        probing = false;
      }
    }

    function openStream(afterRevision: number) {
      closeStream();
      let source: RunEventSource;
      try {
        source = api.eventSource(`${route}/events?after_revision=${afterRevision}`);
      } catch {
        if (replayFallback) {
          accept(replayFallback);
          replayFallback = null;
        }
        if (current && isTerminal(current.run.status)) return;
        setState(previous => ({ ...previous, stale: true }));
        scheduleReconnect();
        return;
      }
      stream = source;

      function consume(event: MessageEvent<string>, resync: boolean) {
        if (stream !== source || signal.aborted) return;
        try {
          const value: unknown = JSON.parse(event.data);
          const snapshot = decodeRunSnapshot(value);
          if (snapshot.run.id !== runId || event.lastEventId !== String(snapshot.revision)) {
            throw new Error('Unexpected event identity.');
          }
          replayFallback = null;
          accept(snapshot, { resync, replay: true });
        } catch {
          closeStream();
          setState(previous => ({ ...previous, stale: true }));
          scheduleReconnect();
        }
      }

      source.addEventListener('run_snapshot', event => consume(event, false));
      source.addEventListener('resync', event => consume(event, true));
      source.onopen = () => {
        if (stream === source && !signal.aborted) {
          setState(previous => ({ ...previous, stale: false, error: null, correlationId: null }));
        }
      };
      source.onerror = () => {
        if (stream !== source || signal.aborted) return;
        if (replayFallback) {
          // On native reconnect the server still uses the original cursor until the first event.
          // Replace it with a cursor matching the GET snapshot we can already show.
          accept(replayFallback);
          replayFallback = null;
          if (stream !== source) return;
          closeStream();
          scheduleReconnect();
        }
        setState(previous => ({ ...previous, stale: true }));
        void probeAccess();
        if (source.readyState === EVENT_SOURCE_CLOSED) scheduleReconnect();
      };
    }

    document.addEventListener('visibilitychange', catchUpWhileHidden);
    void read().then(snapshot => {
      if (signal.aborted) return;
      if (replayFromStart && reload === 0 && document.visibilityState === 'visible') {
        // A newly accepted run may have advanced before its first read.
        if (snapshot.revision === 0) accept(snapshot);
        else replayFallback = snapshot;
        openStream(0);
      } else {
        accept(snapshot);
        if (!isTerminal(snapshot.run.status)) openStream(snapshot.revision);
      }
    }).catch(handleReadFailure);

    return () => {
      controller.abort();
      closeStream();
      clearPending();
      document.removeEventListener('visibilitychange', catchUpWhileHidden);
    };
  }, [runId, replayFromStart, reload]);

  return { ...state, refresh: () => setReload(previous => previous + 1) };
}
