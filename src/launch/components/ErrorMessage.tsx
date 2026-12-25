import { Feedback } from '../../shared/ui';
import { useState } from 'react';
import type { Problem } from '../model';

export function ErrorMessage({ problem }: { problem: Problem }) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const id = problem.correlationId;
  return (
    <Feedback as="div" className="launch-error" kind="alert">
      <span>{problem.message}</span>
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
