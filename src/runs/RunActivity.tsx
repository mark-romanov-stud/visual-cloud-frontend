import Button from '@mui/material/Button';
import { Feedback, Panel } from '../shared/ui';
import { isTerminal, type RunSnapshot } from './model';
import { costLabel, durationLabel, RunStatus } from './presentation';

export function RunActivity({ snapshot, inspect }: {
  snapshot: RunSnapshot; inspect: (nodeId: string, trigger: HTMLElement) => void;
}) {
  const attention = snapshot.states.find(node => node.status === 'FAILED')
    ?? snapshot.states.find(node => node.status === 'RUNNING')
    ?? snapshot.states.findLast(node => node.status === 'SUCCEEDED');
  const attentionTitle = snapshot.workflow.nodes.find(node => node.id === attention?.nodeId)?.title;
  const explanations = snapshot.states.filter(node => node.status === 'SKIPPED' && node.reason);
  const metrics = snapshot.measurements;

  return <Panel as="section" className="run-panel" aria-label="Run activity">
    <h2>Run activity</h2>
    {snapshot.run.failureMessage && <Feedback kind="alert" className="run-warning">
      {snapshot.run.failureMessage}{snapshot.run.failureCode && <small> · {snapshot.run.failureCode}</small>}
    </Feedback>}
    {!snapshot.run.failureMessage && snapshot.run.failureCode && <p className="run-warning">{snapshot.run.failureCode}</p>}
    <div className="run-section-title">
      {attention && attentionTitle
        ? <div className="run-activity-line"><strong>{attentionTitle}</strong><RunStatus value={attention.status} /></div>
        : <p className="muted">No block has started.</p>}
      {attention && <Button data-run-inspect={attention.nodeId} size="small" variant="outlined"
        onClick={event => inspect(attention.nodeId, event.currentTarget)}>
        Inspect block
      </Button>}
    </div>
    {attention?.reason && <p className="muted">{attention.reason}</p>}
    {explanations.length > 0 && <ul className="run-reasons">
      {explanations.map(node => <li key={node.nodeId}>
        {snapshot.workflow.nodes.find(item => item.id === node.nodeId)?.title}: {node.reason}
      </li>)}
    </ul>}
    {(metrics || isTerminal(snapshot.run.status)) && <dl className="run-data run-metrics">
      <div><dt>Observed duration</dt><dd>{durationLabel(metrics?.observedMs ?? null)}</dd></div>
      <div><dt>Modeled cost</dt><dd>{costLabel(metrics?.modeledCost ?? null, metrics?.costModel?.currency)}</dd></div>
      {metrics && metrics.allocatedIdleCost !== null && <div><dt>Included worker idle cost</dt>
        <dd>{costLabel(metrics.allocatedIdleCost, metrics.costModel?.currency)}</dd>
      </div>}
    </dl>}
    {metrics?.unavailableReason && <p className="muted">{metrics.unavailableReason}</p>}
  </Panel>;
}

