import { FocusedWorkspaceSlot } from '../app/FocusedWorkspaceSlot';
import { Feedback, PageHeader, Panel } from '../shared/ui';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Button from '@mui/material/Button';
import { Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import { ArrowLeft, Plus, RefreshCw } from 'lucide-react';
import { imageDescription } from '../contracts/capabilities';
import { RunNodeDetails } from './details';
import { isTerminal } from './model';
import { runDisplayState } from './cancellation';
import { costLabel, durationLabel, readablePriority, RunStatus, sizeLabel } from './presentation';
import { SavedGraph } from './SavedGraph';
import { RunActivity } from './RunActivity';
import { measureDisplayedRevision } from './measure-render';
import { useRun } from './use-run';
import { RunFreshness } from './RunFreshness';
import './run.css';

type RunViewProps = {
  runId: string;
  navigate: (path: string) => void;
  replayFromStart?: boolean;
};

function RunForId({ runId, navigate, replayFromStart = false }: RunViewProps) {
  const runRead = useRun(runId, replayFromStart);
  const { snapshot, error, correlationId, refresh, refreshing, refreshVersion } = runRead;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const trigger = useRef<{ nodeId: string; attribute: string } | null>(null);
  const runPanel = useRef<HTMLDivElement>(null);
  const runHeading = useRef<HTMLHeadingElement>(null);
  const canInspect = selectedId !== null && !!snapshot?.workflow.nodes.some(node => node.id === selectedId);

  useLayoutEffect(() => {
    if (canInspect || !trigger.current) return;
    const { nodeId, attribute } = trigger.current;
    trigger.current = null;
    const panel = runPanel.current;
    const selector = `[${attribute}="${CSS.escape(nodeId)}"]`;
    if (!panel) {
      runHeading.current?.focus();
      return;
    }

    function restore() {
      const button = panel?.querySelector<HTMLElement>(selector);
      if (!button) return false;
      if (document.activeElement !== document.body) return true;
      button.focus();
      return document.activeElement === button;
    }

    if (restore()) return;
    // React Flow may mount the node buttons after the panel has committed.
    const observer = new MutationObserver(() => {
      if (restore()) cleanup();
    });
    observer.observe(panel, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
    const timeout = window.setTimeout(() => {
      if (document.activeElement === document.body) runHeading.current?.focus();
      cleanup();
    }, 500);
    function cleanup() {
      observer.disconnect();
      window.clearTimeout(timeout);
    }
    return cleanup;
  }, [canInspect]);

  useEffect(() => {
    if (!replayFromStart || !snapshot || selectedId || !runPanel.current) return;
    return measureDisplayedRevision(snapshot, runPanel.current);
  }, [snapshot, selectedId, replayFromStart]);

  function openDetails(nodeId: string, from: HTMLElement) {
    const attribute = ['data-run-node', 'data-mobile-run-node', 'data-run-inspect']
      .find(name => from.hasAttribute(name));
    if (attribute) trigger.current = { nodeId, attribute };
    setSelectedId(nodeId);
  }

  function closeDetails() {
    setSelectedId(null);
  }

  if (!snapshot) return <div className="page run-page">
    <PageHeader className="run-heading">
      <h1 ref={runHeading} tabIndex={-1}>Run status</h1>
      <Button size="small" onClick={() => navigate('/workflows')}>Workflows</Button>
      <FocusedWorkspaceSlot />
    </PageHeader>
    <Panel as="section" className="run-panel" role={error ? 'alert' : 'status'}>
      <p>{error ?? 'Loading run…'}</p>
      {correlationId && <p>
        <code>{correlationId}</code>
        {navigator.clipboard && <Button size="small" onClick={() => {
          void navigator.clipboard.writeText(correlationId).then(() => setCopied(true)).catch(() => setCopied(false));
        }}>{copied ? 'Copied' : 'Copy reference'}</Button>}
      </p>}
      {error && <Button size="small" variant="outlined" onClick={() => { setCopied(false); refresh(); }}>Retry</Button>}
    </Panel>
  </div>;

  const version = snapshot.workflow.version;
  const refreshMeasurements = isTerminal(snapshot.run.status) ? refresh : undefined;
  const runAgainUrl = `/workflows/${encodeURIComponent(snapshot.workflow.id)}/versions/${encodeURIComponent(version.id)}/launch`;
  const { status: displayStatus, showCancel } = runDisplayState(snapshot, runRead.acknowledgedRunId);
  const canCancel = showCancel && !runRead.cancelUnavailable;
  const metrics = snapshot.measurements;
  return <div className="page run-page" ref={runPanel} data-revision={snapshot.revision}>
    <PageHeader className="run-route-nav">
      <Button size="small" className="run-back" onClick={() => navigate('/workflows')} startIcon={<ArrowLeft size={17} />}>Workflows</Button>
      <div className="run-route-actions">
        {refreshMeasurements && !canInspect && <Button size="small" variant="outlined" className="run-refresh" aria-label="Refresh measurements" title="Refresh measurements" aria-disabled={refreshing} onClick={() => { if (!refreshing) refreshMeasurements(); }}><RefreshCw size={17} aria-hidden="true" /><span>Refresh measurements</span></Button>}
        {snapshot.canRunAgain && <Button size="small" variant="outlined" startIcon={<Plus size={17} />} onClick={() => navigate(runAgainUrl)}>New run</Button>}
        <FocusedWorkspaceSlot />
      </div>
    </PageHeader>
    <div className="run-studio" data-terminal={isTerminal(snapshot.run.status)}>
      <SavedGraph snapshot={snapshot} open={openDetails} />
      {canInspect && selectedId ? <RunNodeDetails key={selectedId} snapshot={snapshot} nodeId={selectedId} close={closeDetails}
        refresh={refreshMeasurements} freshness={runRead} refreshVersion={refreshVersion} onArtifactUnavailable={refresh} /> : <>
      <header className="run-intro">
        <h1 ref={runHeading} tabIndex={-1}>{snapshot.workflow.name}</h1>
        <p className="run-version-caption">Exact saved version v{version.version} · {snapshot.workflow.nodes.length} blocks</p>
        <div className="run-facts run-summary-line">
          <Feedback kind="status" as="div" aria-label="Run status"><RunStatus value={displayStatus} /></Feedback>
          {isTerminal(snapshot.run.status) && metrics?.observedMs != null && <span>Duration: {durationLabel(metrics.observedMs)}</span>}
          {isTerminal(snapshot.run.status) && metrics?.modeledCost != null && metrics.costModel?.currency &&
            <span title="Modeled cost; not a guaranteed billing amount">Modeled: {costLabel(metrics.modeledCost, metrics.costModel.currency)}</span>}
          <span>{readablePriority(snapshot.run.priority)} priority</span>
        </div>
        {snapshot.input.image && <p className="run-input-caption" title={snapshot.input.name}>{snapshot.input.name} · {sizeLabel(snapshot.input.bytes)} · {imageDescription(snapshot.input.image)}</p>}
      </header>
      {runRead.cancelError && !canCancel && !isTerminal(snapshot.run.status) && <Feedback kind="alert">{runRead.cancelError}</Feedback>}
      <RunFreshness state={runRead} observedAt={snapshot.observedAt} />
      <RunActivity snapshot={snapshot} inspect={openDetails} onArtifactUnavailable={refresh}
        displayStatus={displayStatus} detailsOpen={detailsOpen} onDetailsToggle={setDetailsOpen} cancelAction={canCancel && <Button size="small" variant="outlined"
          disabled={runRead.cancelRequesting || refreshing} onClick={() => setConfirmCancel(true)}>Cancel run</Button>} />
      </>}
    </div>
    <Dialog open={confirmCancel && canCancel} onClose={() => {
      if (!runRead.cancelRequesting) setConfirmCancel(false);
    }} aria-labelledby="cancel-run-title" aria-describedby="cancel-run-description">
      <DialogTitle id="cancel-run-title">Cancel this run?</DialogTitle>
      <DialogContent>
        <p id="cancel-run-description">Request cancellation and keep work that has already completed.</p>
        {runRead.cancelError && <Feedback kind="alert">{runRead.cancelError}</Feedback>}
      </DialogContent>
      <DialogActions className="run-cancel-actions">
        <Button autoFocus disabled={runRead.cancelRequesting} onClick={() => setConfirmCancel(false)}>{runRead.cancelError ? 'Close' : 'Keep running'}</Button>
        <Button color="error" disabled={runRead.cancelRequesting || refreshing || !canCancel}
          onClick={() => void runRead.cancel().then(close => { if (close) setConfirmCancel(false); })}>Confirm cancellation</Button>
      </DialogActions>
    </Dialog>
  </div>;
}

export function RunView(props: RunViewProps) {
  return <RunForId key={props.runId} {...props} />;
}
