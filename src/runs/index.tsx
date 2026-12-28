import { FocusedWorkspaceSlot } from '../app/FocusedWorkspaceSlot';
import { Feedback, PageHeader, Panel, StructuralSkeleton, PendingIndicator } from '../shared/ui';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Button from '@mui/material/Button';
import { Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import { ArrowLeft, Plus } from 'lucide-react';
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
  historyBack?: () => void;
};

function RunForId({ runId, navigate, replayFromStart = false, historyBack }: RunViewProps) {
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
      <Button size="small" onClick={() => historyBack ? historyBack() : navigate('/workflows')}>{historyBack ? 'Back to run history' : 'Workflows'}</Button>
      <FocusedWorkspaceSlot />
    </PageHeader>
    {!error && <div className="run-loading-layout"><StructuralSkeleton label="Loading run…" variant="graph" rows={4} /><StructuralSkeleton label="Loading run details…" rows={2} /></div>}
    {error && <Panel as="section" className="run-panel" role="alert">
      <p>{error}</p>
      {correlationId && <p>
        <code>{correlationId}</code>
        {navigator.clipboard && <Button size="small" onClick={() => {
          void navigator.clipboard.writeText(correlationId).then(() => setCopied(true)).catch(() => setCopied(false));
        }}>{copied ? 'Copied' : 'Copy reference'}</Button>}
      </p>}
      <Button size="small" variant="outlined" disabled={runRead.retryBlocked || refreshing} onClick={() => { setCopied(false); refresh(); }}>{refreshing && <PendingIndicator />}Retry</Button>
    </Panel>}
  </div>;

  const version = snapshot.workflow.version;
  const refreshMeasurements = isTerminal(snapshot.run.status) ? refresh : undefined;
  const runAgainUrl = `/workflows/${encodeURIComponent(snapshot.workflow.id)}/versions/${encodeURIComponent(version.id)}/launch`;
  const { status: displayStatus, showCancel } = runDisplayState(snapshot, runRead.acknowledgedRunId);
  const canCancel = showCancel && !runRead.cancelUnavailable;
  const metrics = snapshot.measurements;
  return <div className="page run-page" ref={runPanel} data-revision={snapshot.revision}>
    <PageHeader className="run-route-nav">
      <Button size="small" className="run-back" onClick={() => historyBack ? historyBack() : navigate('/workflows')} startIcon={<ArrowLeft size={17} />}>{historyBack ? 'Back to run history' : 'Workflows'}</Button>
      <div className="run-route-actions">
        {snapshot.canRunAgain && <Button size="small" variant="outlined" startIcon={<Plus size={17} />} onClick={() => navigate(runAgainUrl)}>New run</Button>}
      </div>
    </PageHeader>
    <div className="run-studio" data-terminal={isTerminal(snapshot.run.status)}>
      <SavedGraph snapshot={snapshot} open={openDetails} selectedId={selectedId} />
      <div className="run-story" inert={canInspect} aria-hidden={canInspect || undefined} data-inspecting={canInspect}>
      <header className="run-intro">
        <h1 ref={runHeading} tabIndex={-1}>{snapshot.workflow.name}</h1>
        {!isTerminal(snapshot.run.status) && <p className="run-version-caption">Version {version.version} · {snapshot.workflow.nodes.length} steps</p>}
        <div className={isTerminal(snapshot.run.status) || displayStatus === "CANCELLING" ? "run-facts run-summary-line" : "run-a11y-label"}>
          <Feedback kind="status" as="div" aria-label="Run status"><RunStatus value={displayStatus} completedLabel /></Feedback>
          {isTerminal(snapshot.run.status) && metrics?.observedMs != null && <span>{durationLabel(metrics.observedMs)}</span>}
          {isTerminal(snapshot.run.status) && metrics?.modeledCost != null && metrics.costModel?.currency &&
            <span title="Modeled cost; not a guaranteed billing amount">{costLabel(metrics.modeledCost, metrics.costModel.currency)}</span>}
          <span>{readablePriority(snapshot.run.priority)}</span>
        </div>
        {snapshot.input.image && <p className="run-input-caption" title={snapshot.input.name}>{snapshot.input.name} · {sizeLabel(snapshot.input.bytes)} · {imageDescription(snapshot.input.image)}</p>}
      </header>
      {runRead.cancelError && !canCancel && !isTerminal(snapshot.run.status) && <Feedback kind="alert">{runRead.cancelError}</Feedback>}
      <RunFreshness state={runRead} observedAt={snapshot.observedAt} />
      <RunActivity snapshot={snapshot} inspect={openDetails} onArtifactUnavailable={refresh}
        refresh={refreshMeasurements} refreshing={refreshing} retryBlocked={runRead.retryBlocked} displayStatus={displayStatus} detailsOpen={detailsOpen} onDetailsToggle={setDetailsOpen} cancelAction={canCancel && <Button size="small" variant="outlined"
          disabled={runRead.cancelRequesting || refreshing || runRead.retryBlocked} onClick={() => setConfirmCancel(true)} aria-label="Cancel run">Cancel</Button>} />
      </div>
      {canInspect && selectedId && <RunNodeDetails key={selectedId} snapshot={snapshot} nodeId={selectedId} close={closeDetails}
        refresh={refreshMeasurements} freshness={runRead} refreshVersion={refreshVersion} onArtifactUnavailable={refresh} />}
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
        <Button color="error" disabled={runRead.cancelRequesting || refreshing || runRead.retryBlocked || !canCancel}
          aria-busy={runRead.cancelRequesting || undefined} onClick={() => void runRead.cancel().then(close => { if (close) setConfirmCancel(false); })}>{runRead.cancelRequesting && <PendingIndicator />}Confirm cancellation</Button>
      </DialogActions>
    </Dialog>
  </div>;
}

export function RunView(props: RunViewProps) {
  return <RunForId key={props.runId} {...props} />;
}
