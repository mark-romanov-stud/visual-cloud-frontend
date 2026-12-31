import { OperationIcon, PageHeader, Panel, StructuralSkeleton, PendingIndicator } from '../shared/ui';
import { useEffect, useId, useRef, useState } from 'react';
import Button from '@mui/material/Button';
import { ChevronDown, X } from 'lucide-react';
import { imageDescription } from '../contracts/capabilities';
import { api, ApiError } from '../api';
import { retryAfterSeconds } from '../auth/mail-validation';
import { RunFreshness, type RunFreshnessState } from './RunFreshness';
import { FileDownload } from './artifacts';
import { decodeNodeDetails, isTerminal, type NodeDetails, type RunSnapshot } from './model';
import { costLabel, dateLabel, durationLabel, readableEnvironment, readablePriority, RunReason, RunStatus, sizeLabel, orderedRunNodeIds, statusName } from './presentation';

type Decision = NodeDetails['decisions'][number];
type Attempt = NodeDetails['attempts'][number];

function ruleDescription(operation: NodeDetails['operation']) {
  const { code, rules } = operation;
  switch (code) {
    case 'validate': {
      const fields: unknown = rules.required_columns;
      if (Array.isArray(fields)) {
        const columns = fields.filter((field): field is string => typeof field === 'string');
        return columns.length > 0 ? `Required columns: ${columns.join(', ')}` : 'No data';
      }
      return 'No data';
    }
    case 'filter': {
      const { column, operator, value } = rules;
      const predicates: Record<string, string> = { GT: '>', LT: '<', EQ: '=' };
      if (typeof column === 'string' && typeof operator === 'string' && typeof value === 'number') {
        return `${column} ${predicates[operator] ?? operator} ${value}`;
      }
      return 'No data';
    }
    case 'transform':
      return typeof rules.source === 'string' && typeof rules.target === 'string'
        ? `Rename ${rules.source} to ${rules.target}` : 'No data';
    case 'resize':
      return typeof rules.max_width === 'number' && typeof rules.max_height === 'number'
        ? `Fit inside ${rules.max_width} × ${rules.max_height} px; output PNG` : 'No data';
    case 'export':
      if (rules.format === 'PNG') return 'Export lossless PNG';
      if (rules.format === 'JPEG') return `Export JPEG${typeof rules.quality === 'number' ? ` · quality ${rules.quality}` : ''}`;
      return rules.delimiter === ',' ? 'Delimit with a comma' : rules.delimiter === ';' ? 'Delimit with a semicolon' : 'No data';
    default:
      return 'No data';
  }
}

function fraction(value: number | null) {
  return value === null ? 'No data' : `${(value * 100).toFixed(2)}%`;
}

function CapacityEvidence({ capacity }: { capacity: NonNullable<Decision['candidates'][number]['workerCapacity']> }) {
  return <div className="run-table-note muted" aria-label="Worker capacity evidence">
    <div>Window: {durationLabel(capacity.windowMs)} · provisioned: {durationLabel(capacity.provisionedMs)}</div>
    <div>Processing: {durationLabel(capacity.processingMs)} · allocated: {capacity.allocatedMs === null ? 'No data' : `${capacity.allocatedMs} ms`}</div>
    <div>Utilization: {fraction(capacity.utilization)} · idle: {fraction(capacity.idleFraction)}</div>
    <div>Idle cost: {costLabel(capacity.idleCost, 'USD')}</div>
    {capacity.load && <div>Load source: {capacity.load.sourceId ?? 'No data'} · busy: {durationLabel(capacity.load.busyMs)} · provisioned: {durationLabel(capacity.load.provisionedMs)}</div>}
  </div>;
}

function ObservationEvidence({ observationId, environment }: { observationId: string | null; environment: string }) {
  const [expanded, setExpanded] = useState(false);
  const valueId = useId();
  if (!observationId) return <span className="run-table-note muted">Observation ID: No data</span>;

  return <div className="run-observation-evidence">
    <button type="button" className="run-observation-toggle" aria-label={`Observation ID for ${environment}`}
      aria-expanded={expanded} aria-controls={valueId} onClick={() => setExpanded(value => !value)}>
      Observation ID <ChevronDown size={14} aria-hidden="true" />
    </button>
    <code className="run-observation-value" id={valueId} hidden={!expanded}>{observationId}</code>
  </div>;
}

function RuntimeDecision({ decision }: { decision: Decision }) {
  const { selected, policy, planNumber, inputId, fallback, explanation, sealedAt, candidates } = decision;
  return <Panel as="section" className="run-panel" aria-label={`Execution decision ${planNumber}`}>
    <h2>Execution decision</h2>
    <p className="muted">Selection for planned attempt {planNumber} · {sealedAt ? dateLabel(sealedAt) : 'Decision not sealed yet'}</p>
    <p className={fallback ? 'run-warning' : undefined}>{fallback && <strong>Fallback · </strong>}{explanation}</p>
    <dl className="run-data run-decision-data">
      <div><dt>Selected environment</dt><dd>{selected ? readableEnvironment(selected.runtime.name) : 'No environment selected'}</dd></div>
      <div><dt>Policy</dt><dd title={policy.id}>Version {policy.version}</dd></div>
      <div><dt>Decision input ID</dt><dd className="run-identifier">{inputId}</dd></div>
      <div><dt>Recorded cost model</dt><dd title={selected?.costModel?.id}>
        {selected?.costModel ? `Version ${selected.costModel.version} · ${selected.costModel.rateDate}` : 'No data'}
      </dd></div>
    </dl>
    {candidates.length > 0 && <>
      <h3>Candidate eligibility</h3>
      <div className="run-table-wrap" tabIndex={0} aria-label="Candidate eligibility table">
        <table className="run-table run-candidate-table">
          <thead><tr><th scope="col">Environment</th><th>Eligibility</th><th>Predicted time</th><th>Predicted cost</th><th>Evidence</th></tr></thead>
          <tbody>
            {candidates.map(option => <tr key={option.id}>
              <th scope="row">{readableEnvironment(option.runtime.name)}
                <span className="muted run-table-note" title={option.runtime.id}>
                  {option.runtime.region} · v{option.runtime.version} · {option.runtime.memoryMiB} MiB
                  {option.runtime.cpuUnits !== null && ` · ${option.runtime.cpuUnits} CPU units`}
                  {option.id === selected?.id ? ' · Selected' : ''}
                </span>
              </th>
              <td>{option.eligible ? 'Eligible' : 'Excluded'}{option.exclusionReason && <span className="run-table-note">{option.exclusionReason}</span>}</td>
              <td>{durationLabel(option.predictedMs)}</td>
              <td title={option.costModel?.accountingScope}>{costLabel(option.predictedCost, option.costModel?.currency)}</td>
              <td>{option.evidence} · n={option.sampleCount}
                <ObservationEvidence observationId={option.observationId} environment={readableEnvironment(option.runtime.name)} />
                {option.uncertainty && <span className="muted run-table-note">{option.uncertainty}</span>}
                {option.workerCapacity && <CapacityEvidence capacity={option.workerCapacity} />}
              </td>
            </tr>)}
          </tbody>
        </table>
      </div>
      <p className="muted">Predicted time and cost use estimates recorded at selection.</p>
    </>}
  </Panel>;
}

function ExecutionAttempt({ attempt, decision, onArtifactUnavailable, showFile = true }: { attempt: Attempt; decision?: Decision; onArtifactUnavailable: () => void; showFile?: boolean }) {
  const metrics = attempt.measurements;
  return <section className="run-attempt" data-attempt-id={showFile ? attempt.id : undefined} aria-label={showFile ? `Execution attempt ${attempt.number}` : `Execution attempt ${attempt.number} diagnostics`}>
    <div className="run-section-title"><h3>Attempt {attempt.number}</h3><RunStatus value={attempt.status} /></div>
    {attempt.safeMessage && <p className="run-warning">{attempt.safeMessage}</p>}
    <dl className="run-data">
      <div><dt>Environment</dt><dd>{decision?.selected ? readableEnvironment(decision.selected.runtime.name) : 'No data'}</dd></div>
      <div><dt>Input</dt><dd>{attempt.input.name} · {sizeLabel(attempt.input.bytes)}{attempt.input.image && ` · ${imageDescription(attempt.input.image)}`}</dd></div>
      <div><dt>Output</dt><dd>{attempt.output ? `${attempt.output.name} · ${sizeLabel(attempt.output.bytes)}${attempt.output.image ? ` · ${imageDescription(attempt.output.image)}` : ''}` : 'No file'}</dd></div>
      <div><dt>Queued</dt><dd>{dateLabel(attempt.queuedAt)}</dd></div>
      <div><dt>Started / finished</dt><dd>{dateLabel(attempt.startedAt)} / {dateLabel(attempt.finishedAt)}</dd></div>
      {attempt.errorCode && <div><dt>Failure category</dt><dd>{attempt.errorCode}</dd></div>}
    </dl>
    {(metrics || isTerminal(attempt.status)) && <dl className="run-data" aria-label="Attempt measurements">
      <div><dt>Processing duration</dt><dd>{durationLabel(metrics?.processingMs ?? null)}</dd></div>
      <div><dt>Actual CPU time</dt><dd>{metrics?.cpuSeconds == null ? 'No data' : `${metrics.cpuSeconds} s`}</dd></div>
      <div><dt>Peak memory</dt><dd>{metrics?.peakBytes == null ? 'No data' : sizeLabel(metrics.peakBytes)}</dd></div>
      <div><dt>Billed duration</dt><dd>{durationLabel(metrics?.billedMs ?? null)}</dd></div>
      <div><dt>Modeled attempt cost</dt><dd>{costLabel(metrics?.modeledCost ?? null, metrics?.costModel?.currency)}</dd></div>
    </dl>}
    {metrics?.unavailableReason && <p className="muted"><RunReason value={metrics.unavailableReason} /></p>}
    {showFile && attempt.output && <FileDownload key={attempt.output.id} file={attempt.output} onUnavailable={onArtifactUnavailable} />}
  </section>;
}

export function RunNodeDetails({ snapshot, nodeId, close, refresh, freshness, refreshVersion, onArtifactUnavailable }: {
  snapshot: RunSnapshot; nodeId: string; close: () => void; refresh?: () => void;
  freshness: RunFreshnessState; refreshVersion: number; onArtifactUnavailable: () => void;
}) {
  const runId = snapshot.run.id;
  const node = snapshot.workflow.nodes.find(item => item.id === nodeId);
  const state = snapshot.states.find(item => item.nodeId === nodeId);
  const executionId = state?.executionId;
  // The node endpoint describes the latest execution, not a historic SSE
  // revision. Re-read only when this execution changes, the run terminates,
  // or measurements are explicitly refreshed. Debounce a burst of transitions.
  const executionKey = `${runId}/${nodeId}/${executionId ?? ''}`;
  const requestKey = JSON.stringify([executionKey, state?.status, state?.currentAttempt,
    state?.reason, state?.retryAt, isTerminal(snapshot.run.status), refreshVersion]);
  const [loaded, setLoaded] = useState<{ executionKey: string; requestKey: string; revision: number;
    details: NodeDetails; fetchedAt: string } | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [failureMessage, setFailureMessage] = useState('Could not load this block’s details.');
  const [retryBlocked, setRetryBlocked] = useState(false);
  const retryNotBefore = useRef(0);
  const rateLimitTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(rateLimitTimer.current), []);
  const [retry, setRetry] = useState(0);
  const latestRevision = useRef(snapshot.revision);
  const back = useRef<HTMLButtonElement>(null);

  const details = loaded?.executionKey === executionKey ? loaded.details : null;
  const error = failedKey === requestKey;
  const updating = !error && loaded?.requestKey !== requestKey;
  const detailStatus = details?.status ?? state?.status ?? 'PENDING';
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const detailAttempt = details?.attempts.reduce<number | null>((number, attempt) => Math.max(number ?? 0, attempt.number), null);
  useEffect(() => { latestRevision.current = snapshot.revision; }, [snapshot.revision]);
  useEffect(() => { back.current?.focus(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    const path = `/runs/${encodeURIComponent(runId)}/nodes/${encodeURIComponent(nodeId)}`;
    const timer = window.setTimeout(() => {
      const revision = latestRevision.current;
      setFailedKey(null);
      void api.request('runs', path, decodeNodeDetails, { signal: controller.signal }).then(result => {
        if (controller.signal.aborted) return;
        if (result.runId !== runId || result.nodeId !== nodeId || (executionId !== undefined && result.executionId !== executionId)) {
          throw new Error('Unexpected execution identity.');
        }
        setLoaded({ executionKey, requestKey, revision, details: result, fetchedAt: new Date().toISOString() });
      }).catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          const denied = failure instanceof ApiError && [401, 403, 404].includes(failure.status);
          if (denied) setLoaded(null);
          setFailureMessage(failure instanceof ApiError && failure.status === 403 ? 'You do not have access to this block’s details.'
            : failure instanceof ApiError && failure.status === 404 ? 'This block’s details are unavailable.'
              : failure instanceof ApiError && failure.status === 429 ? 'Too many requests. Please wait before trying again.'
                : 'Could not load this block’s details.');
          if (failure instanceof ApiError && failure.status === 429) {
            const seconds = retryAfterSeconds(failure.retryAfter);
            if (seconds !== null && seconds > 0) {
              retryNotBefore.current = Date.now() + seconds * 1000;
              setRetryBlocked(true);
              window.clearTimeout(rateLimitTimer.current);
              rateLimitTimer.current = window.setTimeout(() => setRetryBlocked(false), seconds * 1000);
            }
          }
          setFailedKey(requestKey);
        }
      });
    }, Math.max(150, retryNotBefore.current - Date.now()));
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [runId, nodeId, executionId, executionKey, requestKey, retry]);

  const ordered = orderedRunNodeIds(snapshot);
  const stepIndex = ordered?.indexOf(nodeId) ?? -1;
  const currentAttempt = details?.attempts.find(attempt => attempt.number === detailAttempt);
  const currentDecision = details?.decisions.find(decision => decision.id === currentAttempt?.decisionId && decision.planNumber === currentAttempt?.number);
  const metrics = currentAttempt?.measurements;
  const requiredColumns = details?.operation.code === 'validate' && Array.isArray(details.operation.rules.required_columns)
    ? details.operation.rules.required_columns.filter((column): column is string => typeof column === 'string') : null;

  return <section className="run-inspector" aria-label="Inspect block" onKeyDown={event => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      close();
    }
  }}>
    <PageHeader className="run-inspector-header">
      <OperationIcon code={details?.operation.code} />
      <div className="run-inspector-title">
        <h2>{node?.title ?? 'Workflow block'}</h2>
        <p className="muted">{[details?.operation.code, stepIndex >= 0 && ordered ? `Step ${stepIndex + 1} of ${ordered.length}` : null, detailStatus === 'SUCCEEDED' ? 'Completed' : statusName(detailStatus)].filter(Boolean).join(' · ')}</p>
      </div>
      <Button ref={back} className="run-inspector-close" size="small" aria-label="Back to run" onClick={close}><X size={17} aria-hidden="true" /></Button>
    </PageHeader>
    <RunFreshness state={freshness} observedAt={snapshot.observedAt} />
    <section className="run-inspector-primary" data-attempt-id={currentAttempt?.id} aria-label={currentAttempt ? `Execution attempt ${currentAttempt.number}` : "Step details"}>
      {(details ? details.reason : state?.reason) && <p className="run-warning"><RunReason value={details ? details.reason : state?.reason} /></p>}
      {currentAttempt?.safeMessage && currentAttempt.safeMessage !== (details ? details.reason : state?.reason) && <p className="run-warning">{currentAttempt.safeMessage}</p>}
      {currentAttempt?.errorCode && !currentAttempt.safeMessage && <p className="run-warning"><RunReason value={currentAttempt.errorCode} /></p>}
      {details && state?.status !== detailStatus && <p className="muted">Latest step details differ from the displayed graph revision.</p>}
      {updating && details && <p className="muted" role="status">Updating details…</p>}

      {error && <div role="alert"><p>{failureMessage}{details && ' Showing previously loaded details.'}</p><Button size="small" disabled={retryBlocked} onClick={() => setRetry(value => { if (retryNotBefore.current > Date.now()) return value; return value + 1; })}>Retry</Button></div>}
      {!error && !details && <StructuralSkeleton label="Loading execution details…" rows={2} />}
      {details && <>
        {requiredColumns?.length ? <div className="run-rule-columns"><p>Required columns</p><div>{requiredColumns.map(column => <code key={column}>{column}</code>)}</div></div>
          : <p className="run-rule-text">{ruleDescription(details.operation)}</p>}
        <dl className="run-data run-key-value">
          <div><dt>Environment</dt><dd>{currentDecision?.selected ? readableEnvironment(currentDecision.selected.runtime.name) : 'No data'}</dd></div>
          <div><dt>Duration</dt><dd>{durationLabel(metrics?.processingMs ?? null)}</dd></div>
          <div><dt>Modeled cost</dt><dd>{costLabel(metrics?.modeledCost ?? null, metrics?.costModel?.currency)}</dd></div>
        </dl>
        {currentAttempt?.output && <div className="run-step-output"><FileDownload key={currentAttempt.output.id} file={currentAttempt.output} onUnavailable={() => { setRetry(value => value + 1); onArtifactUnavailable(); }} /></div>}
      </>}
    </section>
    <details className="run-diagnostics" open={diagnosticsOpen}>
      <summary onClick={event => {event.preventDefault(); setDiagnosticsOpen(!diagnosticsOpen);}}>Execution details<ChevronDown size={16} aria-hidden="true" /></summary>
      {refresh && <Button size="small" aria-disabled={freshness.refreshing || freshness.retryBlocked} aria-busy={freshness.refreshing || undefined} onClick={() => { if (!freshness.refreshing && !freshness.retryBlocked) refresh(); }}>{freshness.refreshing && <PendingIndicator />}Refresh measurements</Button>}
      <div className="run-details-grid">
      <Panel as="section" className="run-panel" aria-label="Block summary">
        <h2>{node?.title ?? 'Workflow block'}</h2>
        <RunStatus value={detailStatus} />
        {(details ? details.reason : state?.reason) && <p className="run-warning"><RunReason value={details ? details.reason : state?.reason} /></p>}
        {details && loaded && <p className="muted" data-detail-source="live">
          Latest execution details fetched <time dateTime={loaded.fetchedAt}>{dateLabel(loaded.fetchedAt)}</time> independently of run replay (requested at graph revision {loaded.revision}).
          {state?.status !== detailStatus && ` Graph revision ${snapshot.revision}: ${state?.status ?? 'unknown'}.`}
          {updating && ' Updating details…'}
        </p>}

        <dl className="run-data">
          <div><dt>Operation</dt><dd>{details ? `${details.operation.code} · v${details.operation.version}` : 'No data'}</dd></div>
          <div><dt>Rule</dt><dd>{details ? ruleDescription(details.operation) : 'No data'}</dd></div>
          {details && Object.entries(details.operation.rules).map(([name, value]) => <div key={name}>
            <dt>{name.replaceAll('_', ' ')}</dt><dd>{value == null ? 'No data' : typeof value === 'string' ? value : JSON.stringify(value)}</dd>
          </div>)}
          <div><dt>Workflow priority</dt><dd>{readablePriority(snapshot.run.priority)}</dd></div>
          <div><dt>Current attempt</dt><dd>{(details ? detailAttempt : state?.currentAttempt) ?? 'No attempt yet'}</dd></div>
          {state?.retryAt && <div><dt>Retry scheduled (graph revision {snapshot.revision})</dt><dd>{dateLabel(state.retryAt)}</dd></div>}
        </dl>
        {details && details.attempts.length > 0 &&
          details.attempts.map(attempt => <ExecutionAttempt key={attempt.id} attempt={attempt} showFile={attempt.id !== currentAttempt?.id}
            onArtifactUnavailable={() => { setRetry(value => value + 1); onArtifactUnavailable(); }}
            decision={details.decisions.find(decision => decision.id === attempt.decisionId && decision.planNumber === attempt.number)} />)}
      </Panel>
      <div className="run-detail-decisions">
        {details && !details.decisions.length && <Panel className="run-panel">
          <h2>Execution decision</h2>
          <p className="muted">No execution decision recorded.</p>
        </Panel>}
        {details?.decisions.map(decision => <RuntimeDecision key={decision.id} decision={decision} />)}
      </div>
    </div>
    </details>
  </section>;
}
