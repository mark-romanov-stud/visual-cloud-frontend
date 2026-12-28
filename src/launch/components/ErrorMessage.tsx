import { Feedback } from '../../shared/ui';
import { useState } from 'react';
import type { Problem } from '../model';
import { useRetryDeadline } from '../../shared/recovery/retry-after';

export function ErrorMessage({ problem }: { problem: Problem }) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const id = problem.correlationId;
  const retryBlocked = useRetryDeadline(problem.retryAt);
  return (
    <Feedback as="div" className="launch-error" kind="alert">
      <span>{problem.message}</span>
      {retryBlocked && problem.retryAt !== undefined && <span>Try again after <time dateTime={new Date(problem.retryAt).toISOString()}>{new Date(problem.retryAt).toLocaleTimeString()}</time>.</span>}
      {id && (
        <div className="launch-correlation">
          <code>{id}</code>
          <button type="button" className="launch-link" onClick={() => {
            if (navigator.clipboard) {
              void navigator.clipboard.writeText(id).then(() => setCopiedId(id), () => setCopiedId(null));
            }
          }}>{copiedId === id ? 'Copied' : 'Copy ID'}</button>
        </div>
      )}
    </Feedback>
  );
}
