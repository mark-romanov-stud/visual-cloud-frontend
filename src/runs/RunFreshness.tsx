import Button from '@mui/material/Button';
import { Feedback } from '../shared/ui';
import { dateLabel } from './presentation';

export interface RunFreshnessState {
  stale: boolean;
  refreshError: string | null;
  streamError: string | null;
  refreshing: boolean;
  cancelRequesting?: boolean;
  correlationId: string | null;
  refresh: () => void;
}

export function RunFreshness({ state, observedAt }: { state: RunFreshnessState; observedAt: string }) {
  const observed = <time dateTime={observedAt}>{dateLabel(observedAt)}</time>;
  if (state.refreshError || state.streamError) return (
    <Feedback kind="alert" as="div" className="run-warning run-offline">
      {state.refreshError ?? state.streamError} Showing data last observed {observed}.
      {state.correlationId && <p><code>{state.correlationId}</code></p>}
      <Button size="small" variant="outlined" onClick={state.refresh} disabled={state.refreshing || state.cancelRequesting}>Retry</Button>
    </Feedback>
  );
  if (state.refreshing) return <Feedback kind="status" as="div" className="run-warning">Refreshing run details…</Feedback>;
  if (state.stale) return <Feedback kind="status" as="div" className="run-warning run-offline">
    Connection interrupted. Last observed {observed}. Reconnecting…
  </Feedback>;
  return null;
}
