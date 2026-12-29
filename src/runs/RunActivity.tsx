import Button from '@mui/material/Button';
import type { ReactNode } from 'react';
import { Feedback, OperationIcon, Panel, PendingIndicator } from '../shared/ui';
import { operationIcons } from '../shared/ui';
import { ChevronDown, Info } from 'lucide-react';
import { fileDeadlineLabel } from '../retention/deadline-label';
import { useFileRetention } from '../retention/use-file-retention';
import { RunArtifacts } from './artifacts';
import { isTerminal, type RunSnapshot } from './model';
import { costLabel, dateLabel, durationLabel, readablePriority, RunReason, RunStatus, sizeLabel, orderedRunNodeIds, statusName } from './presentation';

export function RunActivity({ snapshot, inspect, onArtifactUnavailable, displayStatus, cancelAction, detailsOpen, onDetailsToggle, refresh, refreshing, retryBlocked }: {
  snapshot: RunSnapshot; inspect: (nodeId: string, trigger: HTMLElement) => void; onArtifactUnavailable?: () => void; displayStatus: string; cancelAction?: ReactNode; refresh?: () => void; refreshing?: boolean; retryBlocked?: boolean; detailsOpen:boolean; onDetailsToggle:(open:boolean)=>void;
}) {
  const inputRetention = useFileRetention(snapshot.input.id,
    snapshot.input.expiresAt === null ? null : Date.parse(snapshot.input.expiresAt), snapshot.input.canDownload);
  const inputExpired = snapshot.input.previewMetadata.state === 'EXPIRED' ||
    snapshot.input.unavailableReason === 'UPLOAD_EXPIRED' || inputRetention.expired;
  const inputUnavailable = !snapshot.input.canDownload || inputRetention.unavailable;
  const inputStatus = inputExpired ? 'Input expired' : inputUnavailable ? 'Input unavailable' : 'Input file expires';
  const inputDeadline = snapshot.input.expiresAt;
  const inputDeadlineText = inputDeadline ? <time dateTime={inputDeadline}>{fileDeadlineLabel(inputDeadline)}</time> : null;
  const attention = snapshot.states.find(node => node.status === 'FAILED')
    ?? snapshot.states.find(node => node.status === 'CANCELLED')
    ?? snapshot.states.find(node => node.status === 'RUNNING')
    ?? snapshot.states.findLast(node => node.status === 'SUCCEEDED');
  const attentionTitle = snapshot.workflow.nodes.find(node => node.id === attention?.nodeId)?.title;
  const explanations = snapshot.states.filter(node => node.status === 'SKIPPED' && node.reason);
  const metrics = snapshot.measurements;
  const terminal = isTerminal(snapshot.run.status);
  const attentionCode = attentionTitle?.toLowerCase() ?? '';
  const ordered = orderedRunNodeIds(snapshot);
  const step = ordered && attention ? ordered.indexOf(attention.nodeId) + 1 : 0;
  const attentionHeading = displayStatus === 'CANCELLING' ? 'Cancelling…'
    : attentionTitle ? `${step && ordered ? `${step} of ${ordered.length} · ` : ''}${attentionTitle}` : 'No block has started.';


  return <section className="run-activity" aria-label="Run activity">
    {!terminal && <Panel as="section" className="run-progress-card">
      <span className="run-attention-icon" data-operation={operationIcons.has(attentionCode) ? attentionCode : 'unknown'}>
        <OperationIcon code={operationIcons.has(attentionCode) ? attentionCode : undefined} />
      </span>
      <h2>{attentionHeading}</h2>
      <p className="muted">{snapshot.input.name} · {readablePriority(snapshot.run.priority)}</p>
      {(inputExpired || inputUnavailable || inputDeadlineText) && <p className="muted">{inputStatus}{inputDeadlineText && <> · {inputDeadlineText}</>}</p>}
      {displayStatus === 'CANCELLING' && <p className="muted">Waiting for server confirmation.</p>}
      <div className="run-progress-actions">
        {cancelAction}

      </div>
    </Panel>}
    {snapshot.run.failureMessage && <Feedback kind="alert" className="run-warning">
      {snapshot.run.failureMessage}{snapshot.run.failureCode && <small> · {snapshot.run.failureCode}</small>}
    </Feedback>}
    {!snapshot.run.failureMessage && snapshot.run.failureCode && <p className="run-warning"><RunReason value={snapshot.run.failureCode} /></p>}
    {terminal && (snapshot.run.status === 'FAILED' || snapshot.run.status === 'CANCELLED') && attention && attentionTitle &&
      <div className="run-section-title run-failure-summary">
        <div className="run-activity-line"><strong>{attentionTitle}</strong><RunStatus value={attention.status} /></div>
        <Button data-run-inspect={attention.nodeId} size="small" variant="outlined"
          onClick={event => inspect(attention.nodeId, event.currentTarget)}>Inspect block</Button>
      </div>}
    {attention?.reason && <p className="muted"><RunReason value={attention.reason} /></p>}
    {explanations.length > 0 && <ul className="run-reasons">
      {explanations.map(node => <li key={node.nodeId}>
        {snapshot.workflow.nodes.find(item => item.id === node.nodeId)?.title}: <RunReason value={node.reason} />
      </li>)}
    </ul>}
    {(terminal || snapshot.results.length > 0) && <RunArtifacts snapshot={snapshot} onUnavailable={onArtifactUnavailable} />}
    {metrics?.unavailableReason && <p className="muted"><RunReason value={metrics.unavailableReason} /></p>}
    {(terminal || snapshot.results.length > 0 || ordered?.some(id => !operationIcons.has(snapshot.workflow.nodes.find(node => node.id === id)!.title.toLowerCase()))) && <details className="run-summary-details" open={detailsOpen}>
      <summary onClick={event => { event.preventDefault(); onDetailsToggle(!detailsOpen); }}><Info size={16} aria-hidden="true" />Run details<ChevronDown size={16} aria-hidden="true" /></summary>
      {!terminal && snapshot.results.length === 0 && <RunArtifacts snapshot={snapshot} onUnavailable={onArtifactUnavailable} />}
      <dl className="run-data run-key-value">
        <div><dt>Run ID</dt><dd className="run-identifier">{snapshot.run.id}</dd></div>
        <div><dt>Started</dt><dd>{dateLabel(snapshot.run.startedAt)}</dd></div>
        <div><dt>Workflow version</dt><dd>v{snapshot.workflow.version.version} · {snapshot.workflow.nodes.length} steps</dd></div>
        <div><dt>Input file</dt><dd>{snapshot.input.name} · {sizeLabel(snapshot.input.bytes)}</dd></div>
        {(inputExpired || inputUnavailable || inputDeadlineText) && <div><dt>{inputStatus}</dt><dd>{inputDeadlineText ?? 'No deadline recorded'}</dd></div>}
        <div><dt>Mode</dt><dd>{readablePriority(snapshot.run.priority)}</dd></div>
        <div><dt>Duration</dt><dd>{durationLabel(metrics?.observedMs ?? null)}</dd></div>
        <div><dt>Modeled cost</dt><dd>{costLabel(metrics?.modeledCost ?? null, metrics?.costModel?.currency)}</dd></div>
      </dl>
      <details className="run-diagnostics">
        <summary>Measurement and execution details<ChevronDown size={16} aria-hidden="true" /></summary>
        <dl className="run-data run-key-value">
          <div><dt>Accepted</dt><dd>{dateLabel(snapshot.run.acceptedAt)}</dd></div>
          <div><dt>Finished</dt><dd>{dateLabel(snapshot.run.finishedAt)}</dd></div>
          {metrics && metrics.allocatedIdleCost !== null && <div><dt>Included worker idle cost</dt><dd>{costLabel(metrics.allocatedIdleCost, metrics.costModel?.currency)}</dd></div>}
        </dl>
        {refresh && <Button size="small" aria-disabled={refreshing || retryBlocked} aria-busy={refreshing || undefined} onClick={() => { if (!refreshing && !retryBlocked) refresh(); }}>{refreshing && <PendingIndicator />}Refresh measurements</Button>}
        {ordered && <section className="run-step-legend" aria-label="Step names and statuses">
          <h2>Step names and statuses</h2>
          <ol aria-label="Step names and statuses">
            {ordered.map(id => {
              const node = snapshot.workflow.nodes.find(item => item.id === id)!;
              const state = snapshot.states.find(item => item.nodeId === id);
              return <li key={id}>{`${node.title} · ${statusName(state?.status ?? 'PENDING')}`}</li>;
            })}
          </ol>
        </section>}
      </details>
    </details>}
  </section>;
}
