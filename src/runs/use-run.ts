import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { decodeRunSnapshot, isTerminal, type RunSnapshot } from './model';

type RunRead = {
  snapshot: RunSnapshot | null;
  stale: boolean;
  error: string | null;
  correlationId: string | null;
};

const waiting: RunRead = { snapshot: null, stale: false, error: null, correlationId: null };

export function useRun(runId: string, measureReplay: boolean) {
  const [state, setState] = useState<RunRead>(waiting);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const route = `/runs/${encodeURIComponent(runId)}`;
    const controller = new AbortController();
    const { signal } = controller;
    let stream: EventSource | null = null;
    let current: RunSnapshot | null = null;
    let retryTimer: number | undefined;
    let probing = false;
    let denied = false;

    setState(waiting);

    function closeStream() {
      stream?.close();
      stream = null;
      window.clearTimeout(retryTimer);
      retryTimer = undefined;
    }

    function accept(snapshot: RunSnapshot, resync = false) {
      if (signal.aborted || denied || snapshot.run.id !== runId) return;
      if (!resync && current && snapshot.revision <= current.revision) return;
      current = snapshot;
      setState({ snapshot, stale: false, error: null, correlationId: null });
      if (isTerminal(snapshot.run.status)) closeStream();
    }

    function handleReadFailure(error: unknown) {
      if (signal.aborted) return;
      const status = error instanceof ApiError ? error.status : null;
      const accessDenied = status === 401 || status === 403 || status === 404;
      if (accessDenied) {
        current = null;
        denied = true;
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
        if (!measureReplay && stream?.readyState === EventSource.CLOSED && isTerminal(snapshot.run.status)) {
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
      let source: EventSource;
      try {
        source = api.eventSource(`${route}/events?after_revision=${afterRevision}`);
      } catch {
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
          accept(snapshot, resync);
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
        setState(previous => ({ ...previous, stale: true }));
        void probeAccess();
        if (source.readyState === EventSource.CLOSED) scheduleReconnect();
      };
    }

    if (measureReplay) {
      // Acceptance only: subscribe immediately on reaching this route after Run acceptance.
      openStream(0);
      void probeAccess();
    } else {
      void read().then(snapshot => {
        if (signal.aborted) return;
        accept(snapshot);
        if (!isTerminal(snapshot.run.status)) openStream(snapshot.revision);
      }).catch(handleReadFailure);
    }

    return () => {
      controller.abort();
      closeStream();
    };
  }, [runId, measureReplay, reload]);

  return { ...state, refresh: () => setReload(previous => previous + 1) };
}
