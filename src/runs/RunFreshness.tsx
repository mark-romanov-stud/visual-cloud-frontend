import Button from '@mui/material/Button';
import { Feedback } from '../shared/ui';
import { dateLabel } from './presentation';

export interface RunFreshnessState {
  stale: boolean;
  refreshError: string | null;
  streamError: string | null;
  refreshing: boolean;
  cancelRequesting?: boolean;
  retryBlocked?: boolean;
  correlationId: string | null;
  refresh: () => void;
}

export function RunFreshness({ state, observedAt }: { state: RunFreshnessState; observedAt: string }) {
  const observed = <time dateTime={observedAt}>{dateLabel(observedAt)}</time>;
  let content = null;
  if (state.refreshError || state.streamError) content = (
    <Feedback kind="alert" as="div" className="run-warning run-offline">
      <span className="run-freshness-copy">{state.refreshError ?? state.streamError} Showing data last observed {observed}.
        {state.correlationId && <span className="run-freshness-reference"><code>{state.correlationId}</code></span>}
      </span>
      <Button size="small" variant="outlined" onClick={state.refresh} disabled={state.refreshing || state.cancelRequesting || state.retryBlocked}>Retry</Button>
    </Feedback>
  );
  else if (state.refreshing) content = <Feedback kind="status" as="div" className="muted">Refreshing run details…</Feedback>;
  else if (state.stale) content = <Feedback kind="status" as="div" className="run-warning run-offline">
    <span className="run-freshness-copy">Connection interrupted. Last observed {observed}. Reconnecting…</span>
    <Button size="small" variant="outlined" onClick={state.refresh} disabled={state.retryBlocked || state.cancelRequesting}>Reconnect</Button>
  </Feedback>;
  return <div className="run-freshness-slot">{content}</div>;
}
