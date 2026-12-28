import { useEffect, useRef, useState } from 'react';
import { api, ApiError, isMock } from '../api';
import { watchClockRestoration } from '../api/server-clock';
import { EVENT_SOURCE_CLOSED, type RunEventSource } from '../api/transport';
import { decodeRunSnapshot, isTerminal, type RunSnapshot } from './model';
import { cancellationDecoder, runDisplayState, type CancellationReply } from './cancellation';
import { retryAfterSeconds } from '../auth/mail-validation';

type RunRead = {
  snapshot: RunSnapshot | null;
  stale: boolean;
  error: string | null;
  correlationId: string | null;
  refreshError: string | null;
  refreshing: boolean;
  refreshVersion: number;
  streamError: string | null;
  acknowledgedRunId: string | null;
  cancelRequesting: boolean;
  cancelUnavailable: boolean;
  cancelError: string | null;
  retryBlocked: boolean;
};

const waiting: RunRead = { snapshot: null, stale: false, error: null, correlationId: null,
  refreshError: null, refreshing: false, refreshVersion: 0, streamError: null,
  acknowledgedRunId: null, cancelRequesting: false, cancelUnavailable: false, cancelError: null, retryBlocked: false };

export function useRun(runId: string, replayFromStart: boolean) {
  const [state, setState] = useState<RunRead>(waiting);
  const [reload, setReload] = useState(0);
  const latest = useRef<RunSnapshot | null>(null);
  const acknowledged = useRef<string | null>(null);
  const unavailable = useRef<string | null>(null);
  const cancelCommand = useRef<(() => Promise<boolean>) | null>(null);
  const refreshCommand = useRef<(() => void) | null>(null);
  // A render-time boolean is insufficient for callbacks captured by a child
  // before the POST started. Scope synchronous ownership to this effect signal.
  const cancelFlight = useRef<AbortSignal | null>(null);
  const deferredRefresh = useRef<AbortSignal | null>(null);
  const retryNotBefore = useRef(0);
  const rateLimitTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(rateLimitTimer.current), []);

  useEffect(() => {
    const route = `/runs/${encodeURIComponent(runId)}`;
    const controller = new AbortController();
    const { signal } = controller;
    let stream: RunEventSource | null = null;
    let current = latest.current?.run.id === runId ? latest.current : null;
    let replayFallback: RunSnapshot | null = null;
    let retryTimer: number | undefined;
    let catchupTimer: number | undefined;
    let recoveryDelay = 1000;
    let recoveryFailures = 0;
    let reconnecting = false;
    let freshnessRevision: number | null = null;
    let probing = false;
    let pendingClockRefresh = false;
    let denied = false;
    let reloadScheduled = false;
    let paintFrame = 0;
    const pending: RunSnapshot[] = [];

    function honorRateLimit(error: unknown) {
      if (!(error instanceof ApiError) || error.status !== 429) return;
      const seconds = retryAfterSeconds(error.retryAfter);
      if (seconds === null || seconds === 0) return;
      retryNotBefore.current = Date.now() + seconds * 1000;
      window.clearTimeout(rateLimitTimer.current);
      setState(previous => ({ ...previous, retryBlocked: true }));
      rateLimitTimer.current = window.setTimeout(() => setState(previous => ({ ...previous, retryBlocked: false })), seconds * 1000);
    }

    function clearPending() {
      window.cancelAnimationFrame(paintFrame);
      paintFrame = 0;
      pending.length = 0;
    }

    function publish(snapshot: RunSnapshot) {
      const fresh = freshnessRevision !== null && snapshot.revision >= freshnessRevision;
      if (fresh) freshnessRevision = null;
      const terminal = isTerminal(snapshot.run.status);
      const accepted = snapshot.run.cancelRequestedAt !== null;
      if (terminal) acknowledged.current = null;
      setState(previous => ({ ...previous, snapshot, error: null, correlationId: null,
        cancelRequesting: cancelFlight.current === signal,
        ...(terminal ? { acknowledgedRunId: null } : {}),
        ...(terminal || accepted ? { cancelError: null } : {}),
        ...(fresh ? { stale: false, streamError: null } : {}) }));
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
      window.clearTimeout(catchupTimer);
      catchupTimer = undefined;
    }

    function accept(snapshot: RunSnapshot, { resync = false, replay = false } = {}) {
      if (signal.aborted || denied || snapshot.run.id !== runId) return;
      if (current && (snapshot.revision < current.revision || (!resync && snapshot.revision === current.revision))) return;
      if (!current || snapshot.revision > current.revision) {
        recoveryDelay = 1000;
        recoveryFailures = 0;
      }
      current = snapshot;
      latest.current = snapshot;
      // Do not clear the warning until the recovered revision actually reaches
      // the displayed snapshot; intermediate replay frames can still be queued.
      if (reconnecting || resync) freshnessRevision = snapshot.revision;
      reconnecting = false;
      window.clearTimeout(catchupTimer);
      catchupTimer = undefined;
      if (replay && !resync && document.visibilityState === 'visible') {
        pending.push(snapshot);
        if (!paintFrame) publishNext();
      } else {
        clearPending();
        publish(snapshot);
      }
      if (isTerminal(snapshot.run.status)) {
        // Even if terminal replay is still queued for paint, never authorize
        // another cancellation against an already finished run.
        setState(previous => ({ ...previous, cancelUnavailable: true }));
        closeStream();
      }
    }

    function handleReadFailure(error: unknown, explicitRefresh = false) {
      if (signal.aborted) return;
      honorRateLimit(error);
      const status = error instanceof ApiError ? error.status : null;
      const accessDenied = status === 401 || status === 403 || status === 404;
      if (accessDenied) {
        current = null;
        latest.current = null;
        denied = true;
        acknowledged.current = null;
        unavailable.current = null;
        clearPending();
        closeStream();
      }
      const message = accessDenied ? status === 403 ? 'You do not have access to this run.' : 'This run is unavailable.'
        : status === 429 ? 'Too many requests. Please wait before trying again.' : 'Could not load the run.';
      const correlationId = error instanceof ApiError ? error.correlationId || null : null;
      setState(previous => current
        ? explicitRefresh
          ? { ...previous, refreshing: false, cancelRequesting: cancelFlight.current === signal, refreshError: 'Could not refresh measurements.', correlationId }
          : { ...previous, refreshing: false, cancelRequesting: cancelFlight.current === signal, stale: true }
        : { ...waiting, error: message, correlationId, retryBlocked: retryNotBefore.current > Date.now() });
    }

    async function read() {
      return api.request('runs', route, decodeRunSnapshot, { signal, cache: 'no-store' }).then(snapshot => {
        if (snapshot.run.id !== runId) throw new Error('Unexpected run ID.');
        return snapshot;
      });
    }

    async function reconcileCancellation(explicitRefresh = false) {
      try {
        const snapshot = await read();
        if (signal.aborted || denied) return;
        // Keep the accepted event queue and monotonic cursor: a cancellation
        // read may race a newer SSE revision, or return an equal terminal one.
        if (!current || snapshot.revision > current.revision) {
          accept(snapshot, { replay: true });
        } else if (explicitRefresh && snapshot.revision < current.revision) {
          throw new Error('Older run snapshot.');
        }
        if (explicitRefresh) setState(previous => ({
          ...previous, refreshing: false, refreshError: null, refreshVersion: previous.refreshVersion + 1,
        }));
      } catch (error) {
        const status = error instanceof ApiError ? error.status : null;
        if (explicitRefresh || status === 401 || status === 403 || status === 404) {
          handleReadFailure(error, explicitRefresh);
        }
      }
    }

    function requestRefresh() {
      if (signal.aborted || retryNotBefore.current > Date.now()) return;
      if (cancelFlight.current === signal) {
        // Queue one authoritative read after POST reconciliation. Do not
        // destroy the live SSE/paint queue just because a child refreshed.
        deferredRefresh.current = signal;
        return;
      }
      if (reloadScheduled) return;
      reloadScheduled = true;
      setState(previous => ({ ...previous, refreshing: true, refreshError: null, streamError: null }));
      setReload(previous => previous + 1);
    }

    async function requestCancellation(): Promise<boolean> {
      // The guard reads the latest accepted snapshot, not an earlier frame
      // currently being painted. The synchronous lock prevents double POSTs.
      if (cancelFlight.current === signal || reloadScheduled || retryNotBefore.current > Date.now()) return false;
      if (signal.aborted || denied || !current
        || unavailable.current === runId || !runDisplayState(current, acknowledged.current).showCancel) return true;
      cancelFlight.current = signal;
      setState(previous => ({ ...previous, cancelRequesting: true, cancelError: null }));
      try {
        let reply: CancellationReply;
        if (isMock) {
          await api.requestNoContent('runs', `/mock/runs/${encodeURIComponent(runId)}/cancel`, { method: 'POST', signal });
          reply = { kind: 'pending', requestedAt: null };
        } else {
          reply = await api.request('runs', `${route}/cancel`, cancellationDecoder(runId), { method: 'POST', signal });
        }
        if (signal.aborted || denied) return true;
        if (reply.kind === 'terminal') {
          // Same-revision SSE already accepted has priority. A newer validated
          // response enters the same queue and never rewrites older frames.
          accept(reply.snapshot, { replay: true });
        } else if (current && !isTerminal(current.run.status)) {
          acknowledged.current = runId;
          setState(previous => ({ ...previous, acknowledgedRunId: runId }));
        }
        return true;
      } catch (error) {
        if (signal.aborted || denied) return true;
        honorRateLimit(error);
        const status = error instanceof ApiError ? error.status : null;
        if (status === 401) {
          handleReadFailure(error);
          return true;
        }
        if (status === 404) {
          unavailable.current = runId;
          setState(previous => ({ ...previous, cancelUnavailable: true }));
          // A legacy run may lack cancellation support while remaining readable.
          await reconcileCancellation();
          if (!signal.aborted && !denied && current && !isTerminal(current.run.status)
            && current.run.cancelRequestedAt === null) {
            setState(previous => ({ ...previous, cancelError: 'Cancellation is unavailable for this run.' }));
          }
          return true;
        }
        // The run can finish while POST is pending. A terminal frame does
        // not supersede an authorization failure above; only other errors
        // may be ignored once the actual outcome is known.
        if (!current || isTerminal(current.run.status)) return true;
        if (status === 0 || (status !== null && status >= 500) || status === null) {
          // Network/service failure is ambiguous: POST may already be committed.
          // Reconcile without replacing the live SSE connection; repeat is safe.
          await reconcileCancellation();
        }
        if (signal.aborted || denied || !current || isTerminal(current.run.status)
          || current.run.cancelRequestedAt !== null || acknowledged.current === runId || !current.canCancel) return true;
        const message = status === 403
          ? 'Cancellation is not allowed from this origin.'
          : 'Could not confirm cancellation. Check the latest status or try again.';
        setState(previous => ({ ...previous, cancelError: message }));
        return false;
      } finally {
        if (cancelFlight.current === signal) {
          if (deferredRefresh.current === signal && !signal.aborted && !denied) {
            // Keep the synchronous guard until the coalesced read finishes;
            // subsequent refresh requests while it runs join that same read.
            deferredRefresh.current = null;
            setState(previous => ({ ...previous, refreshing: true, refreshError: null, streamError: null }));
            await reconcileCancellation(true);
          }
          if (cancelFlight.current === signal) cancelFlight.current = null;
          if (deferredRefresh.current === signal) deferredRefresh.current = null;
          if (!signal.aborted && !denied) setState(previous => ({ ...previous, cancelRequesting: false }));
        }
      }
    }

    cancelCommand.current = requestCancellation;
    refreshCommand.current = requestRefresh;

    function markDisconnected() {
      reconnecting = true;
      freshnessRevision = null;
      setState(previous => ({ ...previous, stale: true }));
    }

    function scheduleReconnect(authoritative = false) {
      if (signal.aborted || denied || retryTimer !== undefined) return;
      if (authoritative && ++recoveryFailures > 5) {
        setState(previous => current
          ? { ...previous, streamError: 'Could not recover the run automatically.' }
          : { ...waiting, error: 'Could not recover the run automatically.' });
        return;
      }
      const delay = Math.max(recoveryDelay, retryNotBefore.current - Date.now());
      recoveryDelay = Math.min(recoveryDelay * 2, 15_000);
      retryTimer = window.setTimeout(() => {
        retryTimer = undefined;
        if (signal.aborted || denied || (current && isTerminal(current.run.status))) return;
        if (authoritative) void recoverSnapshot();
        else openStream(current?.revision ?? 0);
      }, delay);
    }

    // A poisoned event is replayed indefinitely if we reopen at its preceding
    // cursor. Only a validated GET may advance the cursor past that event.
    async function recoverSnapshot() {
      try {
        const snapshot = await read();
        if (signal.aborted || denied) return;
        if (current && snapshot.revision < current.revision) throw new Error('Older run snapshot.');
        replayFallback = null;
        accept(snapshot, { resync: true });
        if (!isTerminal(snapshot.run.status)) openStream(snapshot.revision);
      } catch (error) {
        handleReadFailure(error);
        if (!signal.aborted && !denied) scheduleReconnect(true);
      }
    }

    async function probeAccess(retentionRefresh = false) {
      if (signal.aborted || denied || retryNotBefore.current > Date.now()) return;
      if (probing) { if (retentionRefresh) pendingClockRefresh = true; return; }
      probing = true;
      try {
        const snapshot = await read();
        // Let normal SSE reconnect replay missing revisions. If the server
        // closed the stream and the run is terminal, GET is sufficient.
        if ((!stream || stream.readyState === EVENT_SOURCE_CLOSED) && isTerminal(snapshot.run.status)
          && (!current || snapshot.revision > current.revision)) {
          accept(snapshot, { resync: true });
        } else if (retentionRefresh && current && isTerminal(current.run.status) && snapshot.revision === current.revision && !pending.length) {
          // File availability can change without a new run revision.
          accept(snapshot, { resync: true });
        }
        if (retentionRefresh && !signal.aborted && !denied) {
          setState(previous => ({ ...previous, refreshVersion: previous.refreshVersion + 1 }));
        }
      } catch (error) {
        const status = error instanceof ApiError ? error.status : null;
        if (reconnecting || status === 401 || status === 403 || status === 404) handleReadFailure(error);
      } finally {
        probing = false;
        if (pendingClockRefresh && !signal.aborted && !denied) {
          pendingClockRefresh = false;
          void probeAccess(true);
        }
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
        markDisconnected();
        scheduleReconnect(true);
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
          markDisconnected();
          scheduleReconnect(true);
        }
      }

      source.addEventListener('run_snapshot', event => consume(event, false));
      source.addEventListener('resync', event => consume(event, true));
      source.onopen = () => {
        if (stream !== source || signal.aborted || !reconnecting) return;
        // SSE carries no clock sample. Reconnect also needs a fresh GET;
        // never advance or discard the replay queue based on that clock read.
        void probeAccess();
        // Opening headers only confirms transport. Give replay a chance, then
        // verify the current data with GET if the stream has been silent.
        window.clearTimeout(catchupTimer);
        catchupTimer = window.setTimeout(() => {
          if (stream !== source || signal.aborted || !reconnecting) return;
          closeStream();
          void recoverSnapshot();
        }, 2000);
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
        markDisconnected();
        window.clearTimeout(catchupTimer);
        catchupTimer = undefined;
        void probeAccess();
        if (source.readyState === EVENT_SOURCE_CLOSED) scheduleReconnect();
      };
    }

    document.addEventListener('visibilitychange', catchUpWhileHidden);
    const stopClockWatch = watchClockRestoration(() => { void probeAccess(true); });
    void read().then(snapshot => {
      if (signal.aborted) return;
      if (current && snapshot.revision < current.revision) throw new Error('Older run snapshot.');
      if (reload > 0) setState(previous => ({ ...previous, refreshing: false, refreshError: null, refreshVersion: previous.refreshVersion + 1 }));
      else setState(previous => previous.refreshing ? { ...previous, refreshing: false } : previous);
      if (replayFromStart && reload === 0 && !current && document.visibilityState === 'visible') {
        // A newly accepted run may have advanced before its first read.
        if (snapshot.revision === 0) accept(snapshot);
        else replayFallback = snapshot;
        openStream(0);
      } else {
        accept(snapshot, { resync: true });
        if (!isTerminal(snapshot.run.status)) openStream(snapshot.revision);
      }
    }).catch(error => {
      const terminalRefresh = reload > 0 && current !== null && isTerminal(current.run.status);
      handleReadFailure(error, terminalRefresh);
      if (reload > 0 && current && !isTerminal(current.run.status) && !denied) {
        markDisconnected();
        scheduleReconnect(true);
      }
    });

    return () => {
      controller.abort();
      if (cancelCommand.current === requestCancellation) cancelCommand.current = null;
      if (refreshCommand.current === requestRefresh) refreshCommand.current = null;
      if (cancelFlight.current === signal) cancelFlight.current = null;
      if (deferredRefresh.current === signal) deferredRefresh.current = null;
      closeStream();
      clearPending();
      document.removeEventListener('visibilitychange', catchUpWhileHidden);
      stopClockWatch();
    };
  }, [runId, replayFromStart, reload]);

  return { ...state, cancel: () => cancelCommand.current?.() ?? Promise.resolve(true),
    refresh: () => refreshCommand.current?.() };
}
