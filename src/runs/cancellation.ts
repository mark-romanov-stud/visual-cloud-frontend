import { decodeRunSnapshot, isTerminal, type RunSnapshot } from './model.ts';

export type CancellationReply =
  | { kind: 'pending'; requestedAt: string | null }
  | { kind: 'terminal'; snapshot: RunSnapshot };

export function cancellationDecoder(runId: string) {
  return (value: unknown, httpStatus: number): CancellationReply => {
    if (httpStatus === 202) {
      if (value && typeof value === 'object' && 'run_id' in value && value.run_id === runId
        && 'status' in value && (value.status === 'ACCEPTED' || value.status === 'RUNNING')
        && 'cancel_requested_at' in value && typeof value.cancel_requested_at === 'string'
        && /^\d{4}-\d{2}-\d{2}T/.test(value.cancel_requested_at)
        && Number.isFinite(Date.parse(value.cancel_requested_at))) {
        return { kind: 'pending', requestedAt: value.cancel_requested_at };
      }
      throw new Error('Invalid cancellation acknowledgement.');
    }
    if (httpStatus === 200) {
      // A cancellation response is not a legacy snapshot: false must be
      // explicit in the terminal response's capability contract.
      if (!value || typeof value !== 'object' || !('capabilities' in value)
        || !value.capabilities || typeof value.capabilities !== 'object'
        || !('can_cancel' in value.capabilities) || value.capabilities.can_cancel !== false) {
        throw new Error('Invalid terminal cancellation capability.');
      }
      const snapshot = decodeRunSnapshot(value);
      if (snapshot.run.id === runId && !snapshot.canCancel && isTerminal(snapshot.run.status)) {
        return { kind: 'terminal', snapshot };
      }
    }
    throw new Error('Invalid cancellation response.');
  };
}

// CANCELLING is a presentation state, never a server terminal state.
export function runDisplayState(snapshot: RunSnapshot, acknowledgedRunId: string | null) {
  const active = snapshot.run.status === 'ACCEPTED' || snapshot.run.status === 'RUNNING';
  const pending = active && (snapshot.run.cancelRequestedAt !== null || snapshot.run.id === acknowledgedRunId);
  return { status: pending ? 'CANCELLING' : snapshot.run.status,
    showCancel: active && snapshot.canCancel && !pending };
}
