import { Feedback } from '../../shared/ui';
import type { RunIntent } from '../api';
import type { Recovery, RunState } from '../model';
import { ErrorMessage } from './ErrorMessage';
import { useRetryDeadline } from '../../shared/recovery/retry-after';

export function RunFeedback({ notice, run, launch }: {
  notice: string;
  run: RunState;
  launch: (intent: RunIntent, mode: Recovery) => Promise<void>;
}) {
  const retryBlocked = useRetryDeadline(run.kind === 'uncertain' || run.kind === 'failed' || run.kind === 'blocked' ? run.problem.retryAt : undefined);
  return (
    <>
      {notice && <Feedback className="launch-caution" kind="status">{notice}</Feedback>}
      {run.kind === 'claiming' && <Feedback kind="status">Preparing run submission…</Feedback>}
      {run.kind === 'sending' && <Feedback kind="status">Submitting the run…</Feedback>}
      {run.kind === 'looking-up' && <Feedback kind="status">Checking whether the run started…</Feedback>}
      {(run.kind === 'uncertain' || run.kind === 'failed' || run.kind === 'blocked') && <ErrorMessage problem={run.problem} />}
      {run.kind === 'uncertain' && (
        <button type="button" className="launch-button" disabled={retryBlocked} onClick={() => void launch(run.intent, run.recovery)}>
          {run.recovery === 'send' ? 'Retry the same request' : 'Check run status'}
        </button>
      )}
    </>
  );
}
