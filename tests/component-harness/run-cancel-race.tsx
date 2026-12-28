import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useRun } from '../../src/runs/use-run';
import { runDisplayState } from '../../src/runs/cancellation';

const runId = new URLSearchParams(location.search).get('runId');
if (!runId) throw new Error('Missing fixture run ID.');
const container = document.getElementById('run-cancel-race-root');
if (!container) throw new Error('Missing cancellation race root.');

function RaceHarness({ id }: { id: string }) {
  const run = useRun(id, false);
  // Mimic a delayed file action that retained the first-render refresh callback.
  const [capturedRefresh] = useState(() => run.refresh);
  const snapshot = run.snapshot;
  return <section className="run-page"
    data-revision={snapshot?.revision}
    data-refresh-version={run.refreshVersion}
    data-cancel-requesting={String(run.cancelRequesting)}>
    <div role="status" aria-label="Run status">
      {snapshot ? runDisplayState(snapshot, run.acknowledgedRunId).status : run.error ?? 'Loading'}
    </div>
    <button disabled={run.cancelRequesting} onClick={() => void run.cancel()}>Cancel directly</button>
    <button onClick={capturedRefresh}>Refresh captured callback</button>
  </section>;
}

createRoot(container).render(<RaceHarness id={runId} />);
